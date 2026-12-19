// The player's own combos are stored safely (#932 slice S1; spec: project doc claude/custom-combos-spec.md). Engine
// §3 S.cmb: keepCmb / keepCmbEntry (clean, capped), MAP_KEYS (merged per combo between devices), planTake / mapTake and
// CMB0 (kept by a D&D Beyond sync, with their change times), §2 CORE_KEYS.
// On the built try-out sheets trial-brute (Torgan) and trial-mage (Vexa), invented characters:
// - keepCmb keeps a clean combo and "" (a delete); drops junk ids, wrong kinds, a basic it doesn't know, "<" in a title
//   or a name, a 41-character title, a 61-character name, fewer than two picks, no time made;
// - at most 12 live combos (the oldest kept, the same cut on every device), deletes don't count, at most 200 ids;
// - two devices' new combos both survive a merge, either order; the later edit wins; a delete merges as a delete;
// - an older sync's stored copy (planTake) can't bring a deleted combo back, and its newer combo comes in, both orders;
// - a D&D Beyond sync starts play fresh but keeps S.cmb and its change times; a reload keeps it;
// - another character opened on the same device starts with none; an old record without cmb loads as {}.
// Run: node tools/test/combos-store.js (after node tools/build.js).
const { check, withBrowser, openSheet, url, DIST } = require('./lib');
const path = require('path');

const ready = p => p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn'));
// a combo with these picks, changed by o (built in the page: a function can't be passed in)
const C0 = { t: '', a: ['w', 'Greataxe'], b: null, r: ['x', 'dodge'], c: 1000 };

withBrowser(async browser => {
  const p = await openSheet(browser, 'trial-brute', 390, 'light');

  // ── keepCmb ──
  const clean = await p.evaluate(C0 => { const C = o => Object.assign(JSON.parse(JSON.stringify(C0)), o);
    const L = (n) => 'x'.repeat(n), m = {
      'my-aaaaa1': C({}),                                           // kept
      'my-aaaaa2': '',                                              // a delete: kept
      'my-aaaaa3': C({ t: 'Cleave<b>' }),                           // "<" in the title
      'my-aaaaa4': C({ t: L(41) }),                                 // too long a title
      'my-aaaaa5': C({ a: ['w', L(61)] }),                          // too long a name
      'my-aaaaa6': C({ a: ['z', 'Greataxe'] }),                     // unknown kind
      'my-aaaaa7': C({ r: ['x', 'sneeze'] }),                       // unknown basic
      'my-aaaaa8': C({ r: null }),                                  // only one pick
      'my-aaaaa9': C({ c: 0 }),                                     // no time made
      'my-aaaab1': C({ t: L(40), a: ['s', L(60)] }),                // the longest allowed: kept
      'my-aaaab2': C({ b: ['a', 'Second <Wind'] }),                 // "<" in a name
      'my-aaaab3': C({ t: 7 }),                                     // not text
      'my-aaaab4': C({ t: ' padded ' }),                            // not trimmed
      'auto-rage': C({}), 'my-AAAAAA': C({}), 'my-aaaaa': C({}),    // not our ids
      'my-aaaab5': 'x', 'my-aaaab6': [1], 'my-aaaab7': null };
    return keepCmb(m);
  }, C0);
  check('keepCmb keeps a clean combo, a delete ("") and the longest allowed title and name', clean['my-aaaaa1'] && clean['my-aaaaa2'] === '' && clean['my-aaaab1'], clean);
  check('keepCmb drops junk ids, wrong types, "<", long titles and names, unknown kinds and basics, one pick, no time', Object.keys(clean).sort().join() === 'my-aaaaa1,my-aaaaa2,my-aaaab1', Object.keys(clean));
  check('keepCmb keeps only the known fields', JSON.stringify(clean['my-aaaaa1']) === '{"t":"","a":["w","Greataxe"],"b":null,"r":["x","dodge"],"c":1000}', clean['my-aaaaa1']);

  const cap = await p.evaluate(C0 => { const C = o => Object.assign(JSON.parse(JSON.stringify(C0)), o);
    const m = {}; for (let i = 0; i < 14; i++) m['my-live' + String(i).padStart(2, '0')] = C({ c: 1000 + (13 - i) });   // live13 is the oldest
    for (let i = 0; i < 5; i++) m['my-del' + i + '00'] = '';
    const k = keepCmb(m), live = Object.keys(k).filter(x => k[x]);
    const big = {}; for (let i = 0; i < 260; i++) big['my-' + String(i).padStart(6, '0')] = '';
    return { live: live.sort().join(), dels: Object.keys(k).filter(x => k[x] === '').length, again: JSON.stringify(keepCmb(k)) === JSON.stringify(k), big: Object.keys(keepCmb(big)).length };
  }, C0);
  check('at most 12 live combos, the oldest kept (live00 and live01 are the newest, dropped); deletes don\'t count', cap.live === Array.from({ length: 12 }, (_, i) => 'my-live' + String(i + 2).padStart(2, '0')).join() && cap.dels === 5, cap);
  check('keepCmb is stable (a cleaned map cleans to itself) and holds at most 200 ids', cap.again && cap.big === 200, cap);

  // ── merging between devices (mergeState) ──
  const mg = await p.evaluate(C0 => { const C = o => Object.assign(JSON.parse(JSON.stringify(C0)), o);
    const base = JSON.parse(JSON.stringify(S)); base.cmb = {};
    const a = JSON.parse(JSON.stringify(base)), b = JSON.parse(JSON.stringify(base));
    a.cmb['my-aaaaaa'] = C({ c: 1 }); a.at['cmb.my-aaaaaa'] = tick();
    b.cmb['my-bbbbbb'] = C({ c: 2, t: 'B' }); b.at['cmb.my-bbbbbb'] = tick();
    const ab = mergeState(a, b), ba = mergeState(b, a);
    // a later edit wins, a delete merges as a delete
    const e1 = JSON.parse(JSON.stringify(ab)), e2 = JSON.parse(JSON.stringify(ab));
    e1.cmb['my-aaaaaa'] = C({ c: 1, t: 'old edit' }); e1.at['cmb.my-aaaaaa'] = tick();
    e2.cmb['my-aaaaaa'] = C({ c: 1, t: 'new edit' }); e2.at['cmb.my-aaaaaa'] = tick();
    const d = JSON.parse(JSON.stringify(ab)); d.cmb['my-bbbbbb'] = ''; d.at['cmb.my-bbbbbb'] = tick();
    return { ab: Object.keys(ab.cmb).sort().join(), ba: Object.keys(ba.cmb).sort().join(), same: canon(ab.cmb) === canon(ba.cmb),
      edit: mergeState(e1, e2).cmb['my-aaaaaa'].t, edit2: mergeState(e2, e1).cmb['my-aaaaaa'].t,
      del: mergeState(d, ab).cmb['my-bbbbbb'], del2: mergeState(ab, d).cmb['my-bbbbbb'] };
  }, C0);
  check('two devices\' new combos both survive a merge, either order, the same result', mg.ab === 'my-aaaaaa,my-bbbbbb' && mg.ba === mg.ab && mg.same, mg);
  check('the later edit wins, whichever device merges', mg.edit === 'new edit' && mg.edit2 === 'new edit', mg);
  check('a delete merges as a delete (""), either order', mg.del === '' && mg.del2 === '', mg);

  // ── the stored copy of an older sync (planTake → mapTake), both orders ──
  const pt = await p.evaluate(C0 => { const C = o => Object.assign(JSON.parse(JSON.stringify(C0)), o);
    S.cmb = { 'my-gone01': '', 'my-mine01': C({ c: 5 }) }; const T = tick(); S.at['cmb.my-gone01'] = T; S.at['cmb.my-mine01'] = T;
    PREV = JSON.parse(JSON.stringify(S));
    planTake({ cmb: { 'my-gone01': C({ c: 3 }), 'my-theirs': C({ c: 4, t: 'From the db' }) }, at: { 'cmb.my-gone01': T - 500, 'cmb.my-theirs': T + 50 } });
    const r1 = { gone: S.cmb['my-gone01'], theirs: S.cmb['my-theirs'] && S.cmb['my-theirs'].t, mine: !!S.cmb['my-mine01'], tm: S.at['cmb.my-theirs'] === T + 50 };
    // the other order: the stored copy deleted it later than this device last changed it
    planTake({ cmb: { 'my-mine01': '' }, at: { 'cmb.my-mine01': T + 100 } });
    r1.mineGone = S.cmb['my-mine01'];
    return r1;
  }, C0);
  check('an older sync\'s stored copy can\'t bring a deleted combo back, and its own newer combo comes in with its time', pt.gone === '' && pt.theirs === 'From the db' && pt.mine && pt.tm, pt);
  check('a delete in the stored copy that is newer wins over this device\'s combo', pt.mineGone === '', pt);

  // ── a reload, a D&D Beyond sync, a new character, an old record ──
  await p.evaluate(C0 => { const C = o => Object.assign(JSON.parse(JSON.stringify(C0)), o); S.cmb = Object.assign({}, S.cmb, { 'my-keep01': C({ c: 9, t: 'Keep me' }) }); save(); }, C0);
  await p.reload(); await ready(p);
  check('a reload keeps S.cmb', await p.evaluate(() => S.cmb['my-keep01'] && S.cmb['my-keep01'].t === 'Keep me'));
  await p.evaluate(() => { const k = Object.keys(localStorage).find(x => { try { const v = JSON.parse(localStorage.getItem(x)); return v && v.cmb && v.stamp; } catch (_) { return false; } });
    const v = JSON.parse(localStorage.getItem(k)); v.stamp = '2000-01-01T00:00:00Z'; v.hp = 1; localStorage.setItem(k, JSON.stringify(v)); });
  await p.reload(); await ready(p);
  const sync = await p.evaluate(() => ({ fresh: S.stamp === DATA.syncedAt && S.hp !== 1, keep: !!(S.cmb['my-keep01'] && S.cmb['my-keep01'].t === 'Keep me'), del: S.cmb['my-gone01'],
    t: S.at['cmb.my-keep01'] > 0 && S.at['cmb.my-gone01'] > 0, core: CORE_KEYS.includes('cmb') }));
  check('a D&D Beyond sync starts play fresh but keeps S.cmb, deletes and change times (cmb is a core key)', sync.fresh && sync.keep && sync.del === '' && sync.t && sync.core, sync);

  await p.goto(url(path.join(DIST, 'trial-mage.html'))); await ready(p);
  check('another character on the same device starts with no combos of its own', await p.evaluate(() => DATA.name !== 'Torgan Ironvow' && JSON.stringify(S.cmb) === '{}'));
  const old = await p.evaluate(() => { const s = JSON.parse(JSON.stringify(S)); delete s.cmb; Object.keys(s.at).filter(f => /^cmb\./.test(f)).forEach(f => delete s.at[f]);
    const n = normalizeState(s); return JSON.stringify(n.cmb) + '|' + JSON.stringify(mergeState(JSON.parse(JSON.stringify(S)), s).cmb); });
  check('an old record without cmb loads as {} and merges', old === '{}|{}', old);
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();
});
