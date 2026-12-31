// Item effects you turn on yourself (#627, Menno 3 Dec: D&D Beyond applies nothing for his homebrew Harkon's Bite, so
// "let a player add effects to an item themselves (AC, ability floors, other bonuses)", pick one of the item's options
// (the five were-forms) and switch the form in the Conditions drawer). Engine §11 itemFxMods / fxFold / ifxSet, §1
// derive (fxMods, set-min), §3 S.ifx (keepIfx, IFX0, mapTake), §12b the form switch, src/effects/items.json.
// On the invented raw fixture tools/test/fixtures/raw/sage-trio.json (Odessa Brightscale, Strength 8) holding an
// invented copy of Harkon's Bite (equipped, attuned, no modifiers), at 390 px:
// - the data file is sound: every item has a name, options with ids, modifiers in the engine's shape;
// - the Gear row has an Effects fold; nothing applies before a pick;
// - picking Werewolf: Strength 15 (from 8: the floor), +1 to every save and to every skill check, AC unchanged;
//   "Wolf form" in the Conditions drawer turns +1 AC on, with a chip under the stat tiles; off again from the drawer;
// - unequipped (or not attuned), none of it counts; equipped again, it's back;
// - your own effect on any item (Quarterstaff, from its tooltip's ✨ Effects): +2 AC, removed again with ×;
// - a reload keeps it, and so does a D&D Beyond sync (the stored tracker of an older sync: freshState keeps S.ifx);
// - junk in S.ifx is cleaned (keepIfx), and two devices' changes to two items both survive a merge (mergeState);
// - when D&D Beyond itself has modifiers for the item, the listed effects stay off (nothing counts twice);
// - HP with an effect that raises Constitution (#1275): the same after a reload, on a second device and for someone who
//   views the sheet; never over the maximum once the effect is off, here or there.
// Screenshots: the effects fold and the Conditions drawer at 390 px, light and dark.
// Run: node tools/test/item-effects.js (after node tools/build.js).
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, fixtureSheet, offlineExternal, url, still, OUT, DIST } = require('./lib');

// the data file on its own
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'effects', 'items.json'), 'utf8'));
const MOD = m => Array.isArray(m) && m.length === 3 && ['bonus', 'set-min'].includes(m[0]) && typeof m[1] === 'string' && Number.isInteger(m[2]) && Math.abs(m[2]) <= 30;
check('src/effects/items.json: every item has a name, options with unique ids, modifiers as [type, subtype, number]', Array.isArray(FX.items) && FX.items.every(it =>
  typeof it.match === 'string' && it.match && (it.always || []).every(MOD) && (!it.options || (it.options.length && new Set(it.options.map(o => o.id)).size === it.options.length
    && it.options.every(o => /^[a-z0-9-]{1,30}$/.test(o.id) && o.name && (o.mods || []).every(MOD) && (o.form || []).every(MOD))))));

const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'sage-trio.json'), 'utf8'));
const sheet = (name, ddbMods) => { const raw = JSON.parse(JSON.stringify(RAW)), d = raw.data, wand = d.inventory.find(i => i.id === 880005);
  const it = JSON.parse(JSON.stringify(wand)); it.id = 880099; it.isAttuned = true; delete it.limitedUse;
  it.definition = Object.assign({}, it.definition, { id: 9099, name: 'Harkon’s Bite', type: 'Wondrous item', filterType: 'Wondrous item', rarity: 'Rare', canAttune: true,
    description: '<p>An invented copy for the tests.</p>', grantedModifiers: [] });
  d.inventory.push(it); if (ddbMods) d.modifiers.item = ddbMods;   // (D&D Beyond sends an item's modifiers here, componentId: its definition)
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fixture-' + name + '.html'); fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b)); return f; };
const F = sheet('item-effects');
const F2 = sheet('item-effects-ddb', [{ type: 'bonus', subType: 'saving-throws', value: 1, fixedValue: 1, id: 'x1', entityId: null, componentId: 9099, componentTypeId: 1 }]);
const nums = p => p.evaluate(() => ({ str: D.score.str, strMod: D.mod.str, ac: D.ac, saveDex: D.saves.find(s => s.a === 'dex').bonus, ath: D.skills.find(s => s.name === 'Athletics').bonus,
  chip: !!document.querySelector('#condrow .fxchip, .fxchip') }));
const gearTab = p => p.evaluate(() => { closeTip('now'); showTab('gear'); }).then(() => still(p));
const fold = p => p.evaluate(() => { const f = document.querySelector('[data-panel="gear"] details.ifx[data-fx="9099"]'); if (f && !f.open) f.open = true; return !!f; });
const act = (p, sel) => p.evaluate(sel => { const b = document.querySelector(sel); if (!b) return false; b.click(); return true; }, sel).then(async r => { await still(p); return r; });

withBrowser(async browser => {
  for (const theme of ['light', 'dark']) {
    const p = await openSheet(browser, F, 390, theme); await gearTab(p);
    if (theme === 'light') {
      const n0 = await nums(p);
      check('Harkon\'s Bite has an Effects fold; before a pick nothing applies (Strength 8)', await fold(p) && n0.str === 8, n0);
      check('the fold offers the five were-forms', (await p.evaluate(() => [...document.querySelectorAll('details.ifx[data-fx="9099"] [data-act="ifxopt"][data-o]:not([data-o=""])')].map(b => b.textContent))).join() === 'Werebear,Wereboar,Wererat,Weretiger,Werewolf');
      await act(p, 'details.ifx[data-fx="9099"] [data-act="ifxopt"][data-o="werewolf"]');
      const n1 = await nums(p);
      check('Werewolf: Strength 15 (the floor), +1 to every save, Athletics +3 from Strength and +1 for checks, AC unchanged', n1.str === 15 && n1.strMod === 2 && n1.saveDex === n0.saveDex + 1 && n1.ath === n0.ath + 4 && n1.ac === n0.ac, { n0, n1 });
      check('the choice is in the synced play state (S.ifx), stamped for merging', await p.evaluate(() => S.ifx['9099'] && S.ifx['9099'].o === 'werewolf' && S.ifx['9099'].on === 1 && S.at['ifx.9099'] > 0));
      await fold(p); await p.evaluate(() => document.querySelector('details.ifx[data-fx="9099"]').scrollIntoView({ block: 'center' })); await still(p);
      const sub = await p.evaluate(() => { const s = document.querySelector('details.ifx[data-fx="9099"] .fxsub'), b = s && s.querySelector('[data-act="ifxform"]'); return s && b && { name: s.querySelector('.fxform b').textContent, main: b.classList.contains('primary'), right: s.getBoundingClientRect().right - b.getBoundingClientRect().right, own: !!s.querySelector('.fxadd') }; });
      check('the picked form has its own panel: its name, the switch on the right as the main button, your own effects outside it', !!sub && sub.name === 'Werewolf' && sub.main && sub.right < 20 && !sub.own, sub);
      await p.screenshot({ path: OUT + '/item-effects-fold-light.png' });
      // the form, from the Conditions drawer
      await p.evaluate(() => { window.scrollTo(0, 0); }); await act(p, '#condbtn, [data-act="condmenu"]');
      const row = await p.evaluate(() => { const r = document.querySelector('.condm .fxformrow'); return r ? r.textContent : ''; });
      check('the Conditions drawer has the Wolf form switch', /Wolf form/.test(row), row);
      await act(p, '.condm .fxformrow [data-act="ifxform"]');
      const n2 = await nums(p);
      check('Wolf form on: +1 AC, a chip under the stat tiles', n2.ac === n0.ac + 1 && n2.chip, n2);
      await p.screenshot({ path: OUT + '/item-effects-drawer-light.png' });
      await act(p, '.condm .fxformrow [data-act="ifxform"]');
      const n3 = await nums(p);
      check('ended from the drawer: AC back, no chip', n3.ac === n0.ac && !n3.chip, n3);
      await p.evaluate(() => closeDrawer()); await still(p);
      // not in use: nothing counts
      await p.evaluate(() => gearEq(880099)); await still(p);   // (as its Unequip button does)
      const n4 = await nums(p);
      check('unequipped: Strength 8 again, no +1', n4.str === 8 && n4.saveDex === n0.saveDex, n4);
      await p.evaluate(() => gearEq(880099)); await still(p);
      check('equipped again: back', (await nums(p)).str === 15);
      // your own effect on another item, from its tooltip
      await gearTab(p);
      const qid = await p.evaluate(() => String(DATA.inventory.find(i => i.name === 'Quarterstaff').defId));
      await p.evaluate(() => { const t = document.querySelector('[data-panel="gear"] .card:not(.gearfavs) .term[data-term="Quarterstaff"]'); t.scrollIntoView({ block: 'center' }); t.click(); });
      await p.waitForSelector('.bubble [data-act="ifxshow"]');
      await act(p, '.bubble [data-act="ifxshow"]');
      const opened = await p.evaluate(k => { const f = document.querySelector('details.ifx[data-fx="' + k + '"]'); return !!f && f.open; }, qid);
      check('✨ Effects in the Quarterstaff\'s tooltip opens its effects fold', opened);
      await p.evaluate(k => { const b = document.querySelector('details.ifx[data-fx="' + k + '"] .fxadd'); b.querySelector('.fxt').value = 'ac'; b.querySelector('.fxn').value = '2'; }, qid);
      await act(p, 'details.ifx[data-fx="' + qid + '"] [data-act="ifxadd"]');
      check('your own +2 AC on the Quarterstaff counts', (await nums(p)).ac === n0.ac + 2);
      // a reload with your own effect still on (review, 3 Dec: the page broke while loading)
      await p.reload(); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn'), null, { timeout: 8000 }).catch(() => {});
      check('a reload with your own effect on loads the sheet and keeps the +2 AC', await p.evaluate(() => typeof D !== 'undefined' && !!document.querySelector('#menubtn')) && (await nums(p)).ac === n0.ac + 2 && !p.errs.length, p.errs);
      await gearTab(p); await p.evaluate(k => { const f = document.querySelector('details.ifx[data-fx="' + k + '"]'); if (f) f.open = true; }, qid); await still(p);
      await act(p, 'details.ifx[data-fx="' + qid + '"] [data-act="ifxdel"]');
      check('× removes it again', (await nums(p)).ac === n0.ac && await p.evaluate(k => !(k in S.ifx), qid));
      // kept by a reload, and by a D&D Beyond sync (the stored tracker is from an older sync: a fresh state starts)
      await p.reload(); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn'));
      check('a reload keeps the pick', (await nums(p)).str === 15);
      await p.evaluate(() => { const k = Object.keys(localStorage).find(x => { try { const v = JSON.parse(localStorage.getItem(x)); return v && v.ifx && v.stamp; } catch (_) { return false; } });
        const v = JSON.parse(localStorage.getItem(k)); v.stamp = '2000-01-01T00:00:00Z'; v.hp = 1; localStorage.setItem(k, JSON.stringify(v)); });
      await p.reload(); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn'));
      const after = await p.evaluate(() => ({ stamp: S.stamp === DATA.syncedAt, hp: S.hp, ifx: S.ifx['9099'], str: D.score.str }));
      check('a D&D Beyond sync starts the play state fresh (HP back) but keeps the item effects', after.stamp && after.hp !== 1 && after.ifx && after.ifx.o === 'werewolf' && after.str === 15, after);
      // cleaning and merging
      const clean = await p.evaluate(() => JSON.stringify(keepIfx({ '9099': { o: 'Were wolf<', f: 1, c: [['ac', 2], ['hp', 3], ['saves', 99], ['str', 0]] }, abc: { on: 1 }, '12': 'x', '13': { on: true, f: 1 } })));
      check('junk in S.ifx is cleaned (keepIfx)', clean === '{"13":{"on":1},"9099":{"c":[["ac",2]]}}', clean);
      const merged = await p.evaluate(() => { const a = JSON.parse(JSON.stringify(S)), b = JSON.parse(JSON.stringify(S));
        a.ifx = Object.assign({}, a.ifx, { '111': { on: 1 } }); a.at['ifx.111'] = tick();
        b.ifx = Object.assign({}, b.ifx, { '222': { c: [['ac', 1]] } }); b.at['ifx.222'] = tick();
        const m = mergeState(a, b); return Object.keys(m.ifx).sort().join(); });
      check('two devices\' changes to two items both survive a merge', merged === '111,222,9099', merged);
      // a removal survives a D&D Beyond sync (Gemini, 3 Dec): its time is kept by the stored tracker (IFX0) and by the
      // merge with an older sync's stored copy (mapTake), so that copy can't bring the item back
      const T = await p.evaluate(() => { const t = tick() + 5000, k = Object.keys(localStorage).find(x => { try { const v = JSON.parse(localStorage.getItem(x)); return v && v.ifx && v.stamp; } catch (_) { return false; } });
        const v = JSON.parse(localStorage.getItem(k)); delete v.ifx['9099']; v.at['ifx.9099'] = t; v.stamp = '2000-01-01T00:00:00Z'; localStorage.setItem(k, JSON.stringify(v)); return t; });
      await p.reload(); await p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn'));
      const tomb = await p.evaluate(T => { const kept = S.at['ifx.9099'] === T && !('9099' in S.ifx);
        planTake({ ifx: { '9099': { on: 1, o: 'werewolf' } }, at: { 'ifx.9099': T - 1000 } }); const notBack = !('9099' in S.ifx);
        planTake({ ifx: {}, at: { 'ifx.777': T + 1 } }); return { kept, notBack, only: S.at['ifx.777'] === T + 1 }; }, T);
      check('a removed item effect stays removed through a D&D Beyond sync, and a removal only the stored copy knows is kept', tomb.kept && tomb.notBack && tomb.only, tomb);
      const many = await p.evaluate(() => { const m = { '9099': { on: 1 } }; for (let i = 0; i < 30; i++) m[String(i)] = null; return Object.keys(keepIfx(m)).join(); });
      check('keepIfx drops junk before it counts the 30 (Gemini, 3 Dec)', many === '9099', many);
    } else {
      await fold(p); await act(p, 'details.ifx[data-fx="9099"] [data-act="ifxopt"][data-o="werebear"]'); await fold(p);
      await p.evaluate(() => document.querySelector('details.ifx[data-fx="9099"]').scrollIntoView({ block: 'center' })); await still(p);
      await p.screenshot({ path: OUT + '/item-effects-fold-dark.png' });
      check('dark: Werebear sets Strength 19', (await nums(p)).str === 19);
      // a change that moves no modifier still counts as moved (#646): Rat form has none, so a page must repaint on it
      await act(p, 'details.ifx[data-fx="9099"] [data-act="ifxopt"][data-o="wererat"]');
      const mv = await p.evaluate(() => { const r = { after: fxMoved() }, m0 = JSON.stringify(itemFxMods());
        S.ifx['9099'] = Object.assign({}, S.ifx['9099'], { f: 1 }); r.same = JSON.stringify(itemFxMods()) === m0; r.form = fxMoved();
        mergeAdded(); r.merged = fxMoved(); r.saved = !/ifx/.test(JSON.stringify(DATA.fxMods)); return r; });
      check('Rat form on with no modifier change: fxMoved() says so, and not again once merged in; the snapshot is never in what JSON writes', !mv.after && mv.same && mv.form && !mv.merged && mv.saved, mv);
    }
    check('no page errors (' + theme + ')', !p.errs.length, p.errs);
    await p.close2();
  }
  // D&D Beyond already has modifiers for the item: the listed ones stay off
  const q = await openSheet(browser, F2, 390, 'light'); await gearTab(q);
  const b0 = await nums(q); await fold(q);
  await act(q, 'details.ifx[data-fx="9099"] [data-act="ifxopt"][data-o="werewolf"]');
  const b1 = await nums(q), note = await q.evaluate(() => !!document.querySelector('details.ifx[data-fx="9099"]') && /already applies/.test(document.querySelector('details.ifx[data-fx="9099"]').textContent));
  check('with D&D Beyond\'s own modifiers on the item, the listed effects stay off and the fold says why', b1.str === b0.str && b1.saveDex === b0.saveDex && note, { b0, b1, note });
  const dm = await q.evaluate(() => { const r = { after: fxMoved() }; S.ifx['9099'] = Object.assign({}, S.ifx['9099'], { o: 'wereboar' }); r.boar = fxMoved(); mergeAdded(); r.merged = fxMoved(); return r; });
  check('an item D&D Beyond already applies: a new pick moves no modifier, yet fxMoved() says so (#646)', !dm.after && dm.boar && !dm.merged, dm);
  check('no page errors (D&D Beyond modifiers)', !q.errs.length, q.errs);
  await q.close2();

  // ── HP with an effect that raises Constitution (#1275) ── the maximum under 100 without it and over 100 with it
  let BONUS = 0;
  const hpSheet = n => fixtureSheet('rogue-fighter', d => { d.hp.removed = n; d.hp.bonus = (+d.hp.bonus || 0) + BONUS;
    d.inventory.push(Object.assign({}, d.inventory[0], { id: 900100066, defId: 900200066, name: 'Stone of Testing', qty: 1, equipped: true, attune: false, attuned: false })); }, 'item-effects-hp' + n);
  { const x = await openSheet(browser, hpSheet(0), 390, 'light'), v = await x.evaluate(() => [D.hpMax, D.totalLevel]); BONUS = 99 - v[0]; await x.close2(); }   // (without the effect just under 100, with it over)
  const H = hpSheet(0), K = '900200066', hp = p => p.evaluate(() => ({ hp: S.hp, max: D.hpMax, temp: S.temp, shown: hpVal() }));
  const again = p => p.reload().then(() => p.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn')));
  const con = (p, n) => p.evaluate(([k, n]) => ifxSet(k, e => { if (n) e.c = [['con', n]]; else delete e.c; }), [K, n]);
  const copy = p => p.evaluate(() => JSON.parse(JSON.stringify(S))), take = (p, r) => p.evaluate(r => takeRemote(r), r);
  const A = await openSheet(browser, H, 390, 'light'), B = await openSheet(browser, H, 390, 'light');
  const low = (await hp(A)).max; await con(A, 4); const top = (await hp(A)).max;
  check('the effect moves the maximum over 100', low < 100 && top > 100, { low, top });
  await A.evaluate(() => { S.hp = D.hpMax; S.temp = 7; save(); }); await again(A);
  const h1 = await hp(A);
  check('full HP with the effect: full after a reload, temporary HP too', h1.hp === top && h1.max === top && h1.temp === 7 && h1.shown === top + '/' + top + ' +7', h1);
  const back = await take(B, await copy(A)), h2 = await hp(B);
  check('a second device that didn\'t have the effect: full too, and nothing to send back', h2.hp === top && h2.max === top && h2.temp === 7 && !back, { h2, back });
  // someone who views the sheet
  { const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } }); await offlineExternal(ctx); await ctx.addInitScript(() => { window.SHEET = { mine: false, character: { id: 'viewtest' } }; });
    const v = await ctx.newPage(); await v.goto(url(H)); await v.waitForFunction(() => typeof ui !== 'undefined' && !!document.querySelector('#menubtn')); await take(v, await copy(A));
    const s = await v.evaluate(() => ({ view: VIEW, shown: hpVal() })); check('someone who views the sheet: the same HP', s.view && s.shown === top + '/' + top + ' +7', s); await ctx.close(); }
  await again(B); check('…and after its reload', (await hp(B)).hp === top, await hp(B));
  // off on B while A takes 5 damage: both count, neither shows more than the maximum, and the two copies agree
  await A.evaluate(() => { S.temp = 0; S.hp -= 5; save(); }); await con(B, 0); const h3 = await hp(B);
  check('switched off: HP goes down to the maximum at once', h3.hp === low && h3.max === low, h3);
  const a0 = await copy(A), b0c = await copy(B); await take(A, b0c); await take(B, a0);
  const h4 = [await hp(A), await hp(B)], same = await A.evaluate(r => sameState(S, normalizeState(r)), await copy(B));
  check('5 damage on the other device meanwhile: HP is the lower maximum on both, the same tracker on both', h4.every(x => x.hp === low && x.max === low) && same, { h4, same });
  await again(A); check('…also after a reload', (await hp(A)).hp === low, await hp(A));
  // the item put away instead of the effect switched off, seen by a device that still has it on
  await con(A, 4); await A.evaluate(() => { S.hp = D.hpMax; save(); }); await take(B, await copy(A)); await A.evaluate(() => gearEq(900100066)); await still(A);
  await take(B, await copy(A)); const h5 = [await hp(A), await hp(B)];
  check('the item put away: at most the maximum here and on the other device', h5.every(x => x.hp === low && x.max === low), h5);
  // the item given to a party member: the page is drawn again, HP within the maximum
  await A.evaluate(() => gearEq(900100066)); await still(A); const g = await A.evaluate(() => { S.hp = D.hpMax; save(); const row = { id: 'giftrow00000001', src: '900100066', state: 'accepted', qty: 1, left: 1, fromBase: 1, created: new Date().toISOString(), item: { name: 'Stone of Testing' } };
    giftsTake({ in: [], out: [row], asks: [] }); const r = { hp: S.hp, max: D.hpMax }; giftsTake({ in: [], out: [], asks: [] }); return r; });
  check('the item given away: at most the maximum', g.hp === low && g.max === low, g);
  await A.evaluate(() => gearEq(900100066)); await still(A);
  // broken HP is full health, with the effect
  await A.evaluate(() => { gearEq(900100066); }); await still(A);
  const h6 = await A.evaluate(() => normalizeState(Object.assign(JSON.parse(JSON.stringify(S)), { hp: 'abc' })).hp);
  check('a broken HP in storage is full health, with the effect', h6 === top, h6);
  // the same change time on both, one cut to the lower maximum (a page from before the update does that): the higher number
  const tie = await A.evaluate(([lo, hi]) => { const c = n => { const s = JSON.parse(JSON.stringify(S)); s.hp = n; s.at.hp = 1000; return s; }; return [mergeState(c(lo), c(hi)).hp, mergeState(c(hi), c(lo)).hp]; }, [low, top]);
  check('the same change time, ' + low + ' and ' + top + ' HP: ' + top + ', whichever side merges', tie[0] === top && tie[1] === top, tie);
  check('no page errors (HP)', !A.errs.length && !B.errs.length, A.errs.concat(B.errs));
  await A.close2(); await B.close2();
  // a tracker that starts over, and a device that opens the sheet for the first time: D&D Beyond's HP, with the effect
  for (const gone of [0, 6]) {
    const F3 = hpSheet(gone), C = await openSheet(browser, F3, 390, 'light'), N = await openSheet(browser, F3, 390, 'light');
    await con(C, 4); await C.evaluate(() => { const s = JSON.parse(localStorage.getItem(SKEY)); s.stamp = '2000-01-01T00:00:00Z'; s.hp = 1; localStorage.setItem(SKEY, JSON.stringify(s)); }); await again(C);
    const c1 = await hp(C); await take(N, await copy(C)); const n1 = await hp(N);
    check('started over, ' + gone + ' damage on D&D Beyond: HP with the effect, also on a device that opens for the first time', c1.hp === top - gone && n1.hp === top - gone && n1.max === top, { c1, n1 });
    await C.close2(); await N.close2();
    // the new version meets an older sync's stored copy that knows the effect
    const O = await openSheet(browser, F3, 390, 'light'), o1 = await O.evaluate(k => { planTake({ ifx: { [k]: { c: [['con', 4]] } }, at: { ['ifx.' + k]: 5 } }); save(); if (fxMoved()) addedChanged(); return { hp: S.hp, max: D.hpMax }; }, K);
    check('an older sync\'s stored copy brings the effect in: the same HP (' + gone + ' damage)', o1.hp === top - gone && o1.max === top, o1);
    await O.close2();
  }
});
