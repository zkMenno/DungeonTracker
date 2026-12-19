// The change list against D&D Beyond as it is now (src/engine/21-sync.js syncLive, §10 changes(L)). Why (Menno, 12 Nov):
// the Sync window and the Notes change list showed the last sync's copy under "D&D Beyond", so values he had already
// entered there stayed listed after a reload. Now both compare with a fresh reading. Checked on Pip Mossbottom
// (fixtures/ddb/900000002.json, an invented Warlock), whose sheet is made here from that same answer:
//   • nothing played: the fresh reading of the same answer gives an empty list (every number is read the same way as
//     the page's own: HP, temp HP, inspiration, coins, hit dice, Pact Magic, features, items)
//   • HP, Pact Magic, a feature's uses, gold, an unequipped item and a dropped item played here: all listed against the
//     stored copy; after the same values are entered on D&D Beyond, the list against the new reading is empty
//   • only some entered: the rest stay listed, their D&D Beyond column shows the new reading's value
//   • the Notes card: "D&D Beyond at last sync" plus Check D&D Beyond (own sheet); after Check, "D&D Beyond now" and the
//     entered lines gone; a failed read leaves the list and says so on the button
//   • the Sync window reads D&D Beyond as it opens: its table is the live one; a failed read says so and shows the copy
// Run: node tools/test/sync-live.js (after node tools/build.js), or via bash tools/test.sh sheets.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST } = require('./lib');
const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ddb', '900000002.json'), 'utf8'));
const clone = x => JSON.parse(JSON.stringify(x));

withBrowser(async browser => {
  // the stored sheet: compact() of the answer, as a sync stores it
  const p0 = await openSheet(browser, 'stoutreed');
  const data = await p0.evaluate(raw => JSON.stringify(Object.assign(compact(raw), { syncedAt: '2026-11-01T09:00:00.000Z' })), RAW);
  await p0.close2();
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), F = path.join(OUT, 'fixture-sync-live.html');
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(F, src.replace(/(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/, (m, a, b) => a + data.replace(/</g, '\\u003c') + b));
  const p = await openSheet(browser, F);

  check('nothing played: no lines against the stored copy or the same answer read fresh',
    await p.evaluate(raw => changes().length === 0 && changes(syncLive(raw)).length === 0 ? true : changes(syncLive(raw)).map(c => c.t), RAW) === true,
    await p.evaluate(raw => changes(syncLive(raw)).map(c => c.t), RAW));
  check('a reading of another character is not used', await p.evaluate(raw => syncLive(Object.assign({}, raw, { data: Object.assign({}, raw.data, { id: 1 }) })) === null, RAW));

  // play: HP −5, one Pact Magic slot, one use of an auto counter or class feature, +3 gp, unequip one item, drop another
  const played = await p.evaluate(() => {
    S.hp -= 5; if (RES.some(r => r.key === 'pact')) S.pact = 1;
    const feat = RES.find(r => !r.spell && !/^i_/.test(r.key) && r.max >= 2 && !(S[r.key] || 0)); if (feat) S[feat.key] = 1;
    S.coins.gp = (S.coins.gp || 0) + 3;
    const eq = DDB_INV.find(i => i.equipped && i.qty === 1), drop = DDB_INV.find(i => !i.equipped && i.qty === 1 && i !== eq);
    if (eq) gearEq(eq.id); if (drop) gearDrop(drop.id);
    return { lines: changes().map(c => c.t), pactLvl: (RES.find(r => r.key === 'pact') || {}).slotLevel, feat: feat && feat.name, eq: eq && eq.id, drop: drop && drop.id, pact: RES.some(r => r.key === 'pact') };
  });
  check('played: HP, Pact Magic, a feature, gold and two items listed against the stored copy', played.lines.length === 6 && played.feat && played.eq && played.drop && played.pact, played);

  // the same entered on D&D Beyond
  const entered = clone(RAW), d = entered.data;
  d.removedHitPoints = (d.removedHitPoints || 0) + 5;
  d.pactMagic[played.pactLvl - 1].used = 1;   // (D&D Beyond lists every level; the sheet reads the slot level's)
  const act = Object.values(d.actions || {}).flat().concat(d.classes.flatMap(c => (c.classFeatures || []).map(f => f.definition)))
    .find(a => a && a.name === played.feat && a.limitedUse);
  if (act) act.limitedUse.numberUsed = 1;
  d.currencies.gp = (d.currencies.gp || 0) + 3;
  d.inventory.forEach(i => { if (String(i.id) === String(played.eq)) i.equipped = false; });
  d.inventory = d.inventory.filter(i => String(i.id) !== String(played.drop));
  const after = await p.evaluate(raw => changes(syncLive(raw)).map(c => [c.t, c.here, c.ddb]), entered);
  check('all of it entered on D&D Beyond: nothing left on the list against the fresh reading', after.length === 0 && !!act, { after, act: !!act });

  // only HP and gold entered: Pact Magic, the feature and the two items stay, with D&D Beyond's value from the reading
  const some = clone(RAW); some.data.removedHitPoints = (some.data.removedHitPoints || 0) + 5; some.data.currencies.gp = (some.data.currencies.gp || 0) + 3;
  const part = await p.evaluate(raw => changes(syncLive(raw)).map(c => ({ what: c.what, here: c.here, ddb: c.ddb })), some);
  check('only HP and gold entered: the other four stay listed', part.length === 4 && !part.some(c => /Hit points|Gold/i.test(c.what)), part);

  // the Notes card, on an own web sheet (window.SHEET.read stands in for the server)
  const notes = await p.evaluate(async raw => {
    window.SHEET = Object.assign(window.SHEET || {}, { read: async () => raw }); showTab('notes'); paintChanges(); await new Promise(r => setTimeout(r, 150));
    const card = () => document.querySelector('#notechanges'), out = {};
    out.before = { head: card().querySelector('thead') && card().querySelector('thead').innerText, rows: card().querySelectorAll('tbody tr').length,
      note: (card().querySelector('.chlive') || {}).innerText, btn: !!card().querySelector('[data-act=checkddb]') };
    card().querySelector('[data-act=checkddb]').click(); await new Promise(r => setTimeout(r, 250));
    out.after = { head: card().querySelector('thead') && card().querySelector('thead').innerText, rows: card().querySelectorAll('tbody tr').length, note: (card().querySelector('.chlive') || {}).innerText };
    out.copy = changesText().split('\n').filter(l => /^- /.test(l)).length;
    window.SHEET.read = async () => { throw new Error('offline'); }; LIVE = null; paintChanges();
    const b = card().querySelector('[data-act=checkddb]'); b.click(); await new Promise(r => setTimeout(r, 150));
    out.failed = { btn: b.innerText, rows: card().querySelectorAll('tbody tr').length };
    return out;
  }, some);
  check('Notes before Check: the last sync\'s copy, said so, with a Check button', /at last sync/i.test(notes.before.head) && notes.before.rows === 6 && /last sync/i.test(notes.before.note) && notes.before.btn, notes.before);
  check('Notes after Check: "D&D Beyond now", the two entered lines gone, Copy follows', /now/i.test(notes.after.head) && notes.after.rows === 4 && /checked/i.test(notes.after.note) && notes.copy === 4, notes);
  check('Notes, Check fails: the list stays, the button says so', /Couldn.t reach/.test(notes.failed.btn) && notes.failed.rows === 6, notes.failed);

  // the Sync window: reads D&D Beyond as it opens, shows the live table; Back closes it
  const win = await p.evaluate(async raw => {
    window.SHEET.read = async () => raw; LIVE = null; syncWindow(); await new Promise(r => setTimeout(r, 600));
    const box = document.querySelector('.syncwin'), out = { head: box && box.querySelector('thead') && box.querySelector('thead').innerText, rows: box ? box.querySelectorAll('tbody tr').length : -1 };
    window.SHEET.read = async () => { throw new Error('busy'); };
    const back = [...document.querySelectorAll('button')].find(b => /Back/.test(b.innerText) && b.closest('.modal, dialog, [role=dialog]')); if (back) back.click();
    await new Promise(r => setTimeout(r, 400)); if (menuOpen) { menuOpen = false; paintMenu(); }
    syncWindow(); await new Promise(r => setTimeout(r, 600));
    const box2 = document.querySelector('.syncwin');
    out.failHead = box2 && box2.querySelector('thead') && box2.querySelector('thead').innerText; out.failRows = box2 ? box2.querySelectorAll('tbody tr').length : -1;
    out.failNote = box2 && /Couldn.t reach D&D Beyond/.test(box2.innerText);
    return out;
  }, some);
  check('Sync window: read on opening, "D&D Beyond now", only what D&D Beyond doesn\'t have yet', /now/i.test(win.head) && win.rows === 4, win);
  check('Sync window, read fails: says so, the last sync\'s copy', /at last sync/i.test(win.failHead) && win.failRows === 6 && win.failNote, win);
  check('no page errors', p.errs.length === 0, p.errs);
  await p.close2();
});
