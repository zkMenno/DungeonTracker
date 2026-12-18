// Item effects on two phones (#646): one player, one sheet open on phones A and B. A change on B that moves no
// modifier must still repaint A, without a reload: turning on a form with no modifiers (Rat form, Tiger form), switching
// between two options with the same floor (wereboar to weretiger, Strength 17 both) and picking for an item whose
// modifiers D&D Beyond already applies (the listed ones stay off). Before #646 the Gear fold kept the old state until a
// reload, because src/engine/11-gear-and-traits.js fxMoved() compared only the modifiers.
// Also: A's open Conditions drawer never shows a stale form switch; an HP change on B doesn't redraw A (no false
// repaint: the drawer stays open); a form switched on B while offline reaches A once B is back.
// The invented character Ivo Fernwhistle: Pip's saved D&D Beyond answer (900000002) under a new id, with two copies of
// Harkon's Bite (definitions 990074 and 990075, equipped and attuned); D&D Beyond has a modifier for the second.
// Written to DDB_FIXTURES for the run and removed at the end (as e2e-itempics).
// Run: node tools/test/web/e2e-fxsync.js [server URL] (default http://127.0.0.1:8090, tools/devserver.sh).
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), watch = require('./watch');
const B = watch.B, DIR = process.env.DDB_FIXTURES || path.join(__dirname, '..', 'fixtures', 'ddb');
const ID = '900000074', K1 = '990074', K2 = '990075';
(async () => {
  const { ok } = watch;
  const f = JSON.parse(fs.readFileSync(path.join(DIR, '900000002.json'), 'utf8')), d = f.data;
  d.id = +ID; d.name = 'Ivo Fernwhistle'; d.customItems = [];
  const base = d.inventory.find(i => i.definition && i.definition.filterType !== 'Weapon' && i.definition.filterType !== 'Armor') || d.inventory[0];
  [[K1, 990174], [K2, 990175]].forEach(([def, id]) => { const it = JSON.parse(JSON.stringify(base)); delete it.limitedUse;
    Object.assign(it, { id, equipped: true, isAttuned: true, quantity: 1 });
    it.definition = Object.assign({}, it.definition, { id: +def, name: 'Harkon’s Bite', type: 'Wondrous item', filterType: 'Wondrous item', rarity: 'Rare', canAttune: true,
      description: '<p>An invented copy for the tests.</p>', snippet: '', grantedModifiers: [] });
    d.inventory.push(it); });
  d.modifiers = d.modifiers || {}; d.modifiers.item = (d.modifiers.item || []).concat([{ type: 'bonus', subType: 'saving-throws', value: 1, fixedValue: 1, id: 'fx646', entityId: null, componentId: +K2, componentTypeId: 1 }]);
  const file = path.join(DIR, ID + '.json'); fs.writeFileSync(file, JSON.stringify(f));
  const b = await chromium.launch({ executablePath: watch.CHROMIUM });
  try {
    // Phone A: a fresh account, Ivo added; Phone B: the same login copied, the same sheet
    const a = await watch.make(b, 'fxsync' + Date.now() + '@example.test', { width: 390, height: 844 });
    await watch.addChar(a, 'https://www.dndbeyond.com/characters/' + ID); await watch.saved(a);
    const url = a.url(), auth = await a.evaluate(() => localStorage.getItem('pocketbase_auth'));
    const ctxB = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await ctxB.newPage(); p.setDefaultTimeout(30000); p.errs = []; watch(p, p.errs);
    await p.goto(B + '/'); await p.evaluate(v => localStorage.setItem('pocketbase_auth', v), auth);
    await p.goto(url); await p.waitForSelector('#vitals');
    // both live: an HP change each way arrives (no fixed waits, R13)
    const hp = async (from, to) => { const n = await from.evaluate(() => { S.hp = Math.max(1, S.hp - 1); save(); return S.hp; });
      return watch.until(to, n => S.hp === n, n, 20000); };
    ok('the two phones see each other\'s saves', await hp(a, p) && await hp(p, a));
    // A: the Gear tab with both effects folds open
    await a.evaluate(([k1, k2]) => { FX_OPEN.add(k1); FX_OPEN.add(k2); render(); showTab('gear'); }, [K1, K2]); await watch.still(a);
    ok('A has both folds and nothing to catch up on (fxMoved false after load)', await a.evaluate(([k1, k2]) => !!document.querySelector('details.ifx[data-fx="' + k1 + '"]') && !!document.querySelector('details.ifx[data-fx="' + k2 + '"]') && !fxMoved(), [K1, K2]));
    const on = (k, sel) => 'details.ifx[data-fx="' + k + '"] ' + sel + '[aria-pressed="true"]';
    const shows = (pg, sel, t) => watch.until(pg, s => !!document.querySelector(s), sel, t || 20000);
    const act = (pg, kind, k, o) => pg.evaluate(([kind, k, o]) => ifxAct(kind, o == null ? { k } : { k, o }), [kind, k, o]);
    const nums = pg => pg.evaluate(() => ({ str: D.score.str, dex: D.score.dex, ac: D.ac, save: D.saves.map(s => s.bonus).join() }));
    // a. Wererat, then Rat form (no modifiers): the second step only once A shows the first, so they can't arrive together
    await act(p, 'ifxopt', K1, 'wererat');
    ok('a1: Wererat picked on B shows on A', await shows(a, on(K1, '[data-act="ifxopt"][data-o="wererat"]')));
    await a.evaluate(() => { window.scrollTo(0, 0); openDrawer('cond'); }); await watch.still(a);
    ok('d0: A\'s Conditions drawer is open with the Rat form switch off', await a.evaluate(k => { const x = document.querySelector('.condm [data-act="ifxform"][data-k="' + k + '"]'); return !!x && x.getAttribute('aria-pressed') !== 'true' && !document.querySelector('#hpedit').hidden; }, K1));
    await act(p, 'ifxform', K1);
    ok('a2: Rat form on B shows on A\'s Gear fold, without a reload', await shows(a, on(K1, '[data-act="ifxform"]')));
    ok('d1: A\'s open drawer is closed or shows Rat form on, never a stale switch', await a.evaluate(k => { const box = document.querySelector('#hpedit'), x = document.querySelector('.condm [data-act="ifxform"][data-k="' + k + '"]');
      return !box || box.hidden || (!!x && x.getAttribute('aria-pressed') === 'true'); }, K1));
    await a.evaluate(() => { if (document.querySelector('#hpedit').hidden) openDrawer('cond'); }); await watch.still(a);
    ok('d2: reopened, the drawer\'s Rat form switch is on', await a.evaluate(k => { const x = document.querySelector('.condm [data-act="ifxform"][data-k="' + k + '"]'); return !!x && x.getAttribute('aria-pressed') === 'true'; }, K1));
    // e. no false repaint: an HP change on B leaves A's drawer open
    const drawn = await a.evaluate(() => { window.__fx646 = document.querySelector('#hpedit'); return !document.querySelector('#hpedit').hidden; });
    await hp(p, a);
    ok('e: an HP change on B doesn\'t redraw A (the open drawer stays open, fxMoved false)', drawn && await a.evaluate(() => window.__fx646 === document.querySelector('#hpedit') && !document.querySelector('#hpedit').hidden && !fxMoved()));
    await a.evaluate(() => closeDrawer()); await watch.still(a);
    // b. Wereboar, then weretiger (Strength 17 both; a new pick clears the form)
    await act(p, 'ifxopt', K1, 'wereboar');
    ok('b1: Wereboar on B shows on A', await shows(a, on(K1, '[data-act="ifxopt"][data-o="wereboar"]')));
    const s1 = await nums(a);
    await act(p, 'ifxopt', K1, 'weretiger');
    ok('b2: weretiger on B shows on A (same Strength 17), wereboar no longer on', await shows(a, on(K1, '[data-act="ifxopt"][data-o="weretiger"]'))
      && await a.evaluate(s => !document.querySelector(s), on(K1, '[data-act="ifxopt"][data-o="wereboar"]')) && (await nums(a)).str === s1.str, [s1, await nums(a)]);
    // c. the copy D&D Beyond already applies: a pick on B shows on A, and nothing counts twice
    const c0 = await nums(a);
    await act(p, 'ifxopt', K2, 'werewolf');
    ok('c: a pick for the item D&D Beyond applies shows on A, numbers unchanged', await shows(a, on(K2, '[data-act="ifxopt"][data-o="werewolf"]')) && JSON.stringify(await nums(a)) === JSON.stringify(c0), [c0, await nums(a)]);
    // f. an offline phone coming back: Tiger form switched on B while offline reaches A once B is online again
    // (B stays offline until its save has failed and the change is marked unsent, so the way back is the resend: review nit)
    await ctxB.setOffline(true); await act(p, 'ifxform', K1);
    ok('f0: offline, B keeps the change as unsent', await watch.until(p, () => !remoteTimer && !pushing && dirtyAt() > 0, null, 20000));
    await ctxB.setOffline(false);   // (the browser's 'online' event sends it, §3)
    ok('f: Tiger form switched on B while offline shows on A once B is back', await shows(a, on(K1, '[data-act="ifxform"]'), 30000));
    await watch.still(a); await a.screenshot({ path: watch.shot('fxsync-a-gear.png') });
    ok('no page errors', !a.errs.length && !p.errs.filter(e => !/network|fetch|Failed to load/i.test(String(e))).length, [a.errs, p.errs]);
  } finally { await b.close(); try { fs.unlinkSync(file); } catch (_) {} }
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
