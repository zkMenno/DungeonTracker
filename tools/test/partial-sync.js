// Choosing what a sync brings in (src/engine/21-sync.js: syncRows, syncPart, syncMerge, syncPickBox, syncChoose,
// syncPartApply; Menno, 3 Nov: "only import this item and not the rest of my character from D&D Beyond").
// On the invented rogue-fighter fixture (Pip Marrowby): D&D Beyond's side gets a new item (an invented "Infernal Puzzle
// Box of endless snackage"), one dagger fewer, no rope, 5 more HP, a level, a spell and more gold. Checks: the
// differences as rows (each item on its own line, the rest grouped); bringing in only the new item (it's in Gear,
// nothing else changed: HP max, level, spells, coins, the rope; the tracker keeps its values); the left-out
// differences still show afterwards; a picked dagger change clears a local drop while an unpicked item keeps its
// unequip; Wild Magic's surge table is only read again with the features; bringing in all the rest makes it match;
// the pick window (three sections, #95: switches, "Bring in N of M", the left-out line, Cancel) at 390 px dark and light; and the
// claude.ai Pull path (a stand-in for the Claude app's browser and the artifact save) with a pick.
// Run: node tools/test/partial-sync.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
// Screenshots: $PSYNC_SHOTS, else $OUT.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, fixtureSheet, OUT } = require('./lib');
const { pkNone, pkAll, pkTick, pkOpen } = require('./pick');
const SHOTS = process.env.PSYNC_SHOTS || OUT; fs.mkdirSync(SHOTS, { recursive: true });
const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false });
const DAGGER = '900100004', SWORD = '900100003', ROPE = '900100010', BOX = '900100050';
const CURE = { name: 'Cure Wounds', level: 1, school: 'Evocation', from: 'Fighter', ab: null, prepared: true, always: false, slot: true, lu: null, ritual: false, conc: false,
  castTime: '1 action', range: 0, origin: 'Ranged', aoe: null, duration: 'Instantaneous', save: null, attack: null, scale: 'spellscale', dmg: [], heal: { dice: '2d8', mod: true, up: [] },
  extra: [], higher: true, text: 'Cure Wounds.' };
// D&D Beyond's version (compact): the stored one with these changes
const ddbSide = d => {
  d = JSON.parse(JSON.stringify(d));
  const dagger = d.inventory.find(i => String(i.id) === DAGGER);
  d.inventory.push(Object.assign({}, dagger, { id: +BOX, defId: 900200050, name: 'Infernal Puzzle Box of endless snackage', type: 'Wondrous item', filter: 'Wondrous item', sub: null,
    qty: 1, equipped: false, magic: true, rarity: 'Rare', weight: 2, damage: null, dmgType: null, props: [], base: null, attackType: null, category: null, text: 'Snacks, forever.' }));
  dagger.qty = 1;
  d.inventory = d.inventory.filter(i => String(i.id) !== ROPE);
  d.hp.base += 5; d.classes[1].level += 1; d.spells = (d.spells || []).concat([CURE]); d.currency.gp += 10;
  return d;
};
const dataRe = /(<script id="trial-brute-data" type="application\/json">)([\s\S]*?)(<\/script>)/;
const writeData = (f, data) => { const src = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, src.replace(dataRe, (m, a, b, c) => a + JSON.stringify(data).replace(/</g, '\\u003c') + c)); };

withBrowser(async browser => {
  const F = fixtureSheet('rogue-fighter', null, 'partial-sync');
  const p = await openSheet(browser, F, 390, 'dark');

  // ── the differences as rows ──
  const B = ddbSide(await p.evaluate(() => syncStored()));
  const r = await p.evaluate(b => syncRows(syncStored(), b), B);
  const keys = r.map(x => x.k), row = k => r.find(x => x.k === k) || {};
  check('rows: the new item, the dagger and the rope each on their own line, first', keys.slice(0, 3).sort().join() === ['i:' + BOX, 'i:' + DAGGER, 'i:' + ROPE].sort().join() && r.slice(0, 3).every(x => x.item), r);
  check('rows: "New on D&D Beyond", "Quantity 2 → 1", "Removed on D&D Beyond"', row('i:' + BOX).d === 'New on D&D Beyond' && row('i:' + DAGGER).d === 'Quantity 2 → 1' && row('i:' + ROPE).d === 'Removed on D&D Beyond', r);
  check('rows: the rest grouped, one line each (level and HP together, spells, coins)', keys.slice(3).join() === 'level,spells,coins', keys);
  check('rows: in sections (#95): the new item and the rope under Items, the dagger count and the coins under Usage, level and spells under Skills',
    r.map(x => x.k.replace(/^i:\d+$/, m => m === 'i:' + BOX ? 'box' : m === 'i:' + ROPE ? 'rope' : 'dagger') + '=' + x.s).sort().join() === 'box=items,coins=usage,dagger=usage,level=skills,rope=items,spells=skills', r);
  check('rows: what changed under each group (level, HP max, the spell, the gold)', /^Level 6 → 7: .*Fighter 4/.test(row('level').d) && /HP max \d+ → \d+/.test(row('level').d)
    && row('spells').d === 'New: Cure Wounds' && row('coins').d === 'gp 42 → 52', r);

  // ── syncPart: only the new item ──
  const m = await p.evaluate(([b, box]) => { const a = syncStored(), o = syncPart(a, b, new Set(['i:' + box]));
    const strip = d => JSON.stringify(Object.assign({}, d, { inventory: null }));
    return { inv: o.inventory.map(i => String(i.id)), rest: strip(o) === strip(a), dagger: o.inventory.find(i => i.name === 'Dagger').qty, after: syncRows(o, b).map(x => x.k) }; }, [B, BOX]);
  check('only the item: it joins the inventory (at the end), with its own definition', m.inv[m.inv.length - 1] === BOX && m.inv.length === 14, m);
  check('only the item: everything else exactly as stored (HP, level, spells, coins), the rope still there, 2 daggers', m.rest && m.inv.includes(ROPE) && m.dagger === 2, m);
  check('only the item: the other differences are still there next time', m.after.join() === ['i:' + DAGGER, 'i:' + ROPE, 'level', 'spells', 'coins'].join(), m.after);
  // an item's own modifiers come with it (a magic item's +1 AC), and go with a removed one
  const mods = await p.evaluate(b => { b = JSON.parse(JSON.stringify(b)); const box = b.inventory.find(i => i.name.startsWith('Infernal')); box.equipped = true;
    b.mods.push({ src: 'item', type: 'bonus', sub: 'armor-class', value: 1, fixed: null, dice: null, comp: box.defId, statId: null, label: 'Armor Class' });
    const a = syncStored(), o = syncPart(a, b, new Set(['i:' + box.id])), no = syncPart(a, b, new Set(['coins']));
    return { with: derive(o).ac - derive(a).ac, without: derive(no).ac - derive(a).ac, rows: syncRows(o, b).length }; }, B);
  check('a picked magic item brings its own modifiers (+1 AC); unpicked, its modifiers stay out', mods.with === 1 && mods.without === 0, mods);

  // ── the pick window ──
  await p.evaluate(b => { window.__B = b; window.__pick = 'open'; syncPickBox(syncRows(syncStored(), b)).then(v => { window.__pick = v ? [...v] : null; }); }, B);
  await p.waitForSelector('.pkbox');
  const ui = () => p.evaluate(() => { const ok = document.querySelector('.pkbox [data-m="1"]'), note = document.querySelector('.pknote');
    return { n: document.querySelectorAll('.pkbox [data-pk]').length, on: document.querySelectorAll('.pkbox [data-pk]:checked').length, label: ok.textContent.trim(), off: ok.disabled,
      note: note.hidden ? '' : note.textContent, secs: [...document.querySelectorAll('.pkbox [data-sec]')].map(x => x.dataset.sec + ':' + x.querySelector('[data-ps]').getAttribute('aria-checked') + ':' + (x.querySelector('.fold.shut') ? 'shut' : 'open')).join(),
      sums: [...document.querySelectorAll('.pkbox .pksum')].map(x => x.textContent),
      okRight: ok.getBoundingClientRect().left > document.querySelector('.pkbox [data-m="0"]').getBoundingClientRect().left, cancel: document.querySelector('.pkbox [data-m="0"]').textContent.trim() }; });
  let u = await ui();
  check('window: three sections, all shut, Skills and Items on, Usage off (#95), "Bring in 4 of 6" on the right, Cancel on the left', u.n === 6 && u.on === 4 && u.label === 'Bring in 4 of 6'
    && u.secs === 'skills:true:shut,items:true:shut,usage:false:shut' && u.okRight && u.cancel === 'Cancel', u);
  check('window: each shut section says what changed in one line', u.sums[0] === 'Level and spells' && u.sums[1] === '1 new item and 1 item removed' && u.sums[2] === 'Coins and 1 item count', u.sums);
  check('window: the line under it says Usage and counters is left out', /^Left out: Usage and counters \(you can bring them in later\)\./.test(u.note), u.note);
  await pkNone(p); u = await ui();
  check('every switch off: nothing ticked, the main button can\'t be pressed and says "Bring in 0 of 6"', u.on === 0 && u.off && u.label === 'Bring in 0 of 6' && /Nothing is ticked/.test(u.note) && u.secs === 'skills:false:shut,items:false:shut,usage:false:shut', u);
  await pkTick(p, 'i:' + BOX); u = await ui();
  check('ticking the new item: "Bring in 1 of 6", Items opened and on with "(1 of 2 picked)", the line names what\'s left out (whole sections by name)', u.on === 1 && !u.off && u.label === 'Bring in 1 of 6'
    && /^items:true:open$/.test(u.secs.split(',')[1]) && / \(1 of 2 picked\)$/.test(u.sums[1])
    && /^Left out: Skills, features and actions, Rope, Usage and counters \(you can bring them in later\)\./.test(u.note), u);
  await p.waitForTimeout(400);   // (the window's opening animation scales it)
  const sizes = await p.evaluate(() => { const box = document.querySelector('.pkbox').getBoundingClientRect(), rows = [...document.querySelectorAll('.pkrow, .pkhb, .pkbox .mbtns .btn')].filter(x => !x.closest('.fold.shut')).map(x => x.offsetHeight);
    const t = getComputedStyle(document.querySelector('.pkt b')).fontSize, d = getComputedStyle(document.querySelector('.pkt .chw')).fontSize;
    return { fits: box.top >= 0 && box.bottom <= innerHeight, minH: Math.min(...rows), t, d, wide: document.documentElement.scrollWidth <= innerWidth }; });
  check('390 px: the window fits the screen, every target at least 44 px, 18 px text, no sideways scroll', sizes.fits && sizes.minH >= 44 && sizes.t === '18px' && sizes.d === '18px' && sizes.wide, sizes);
  await p.mouse.move(0, 0); await p.waitForTimeout(400); await shot(p, 'sync-pick-390-dark');
  await pkAll(p); u = await ui();
  check('every switch on: everything ticked, "Bring in all", no left-out line', u.on === 6 && u.label === 'Bring in all' && !u.note && u.secs.split(',').every(x => /:true:/.test(x)), u);
  await p.click('.pkbox [data-m="0"]'); await p.waitForTimeout(150);
  check('Cancel: the window closes with nothing picked', await p.evaluate(() => window.__pick === null && !document.querySelector('.pkbox')));

  // ── bringing in only the new item, through syncChoose and syncMerge (D&D Beyond's answer stands in for compact()) ──
  // first, at the table: 7 damage, a dagger dropped and the shortsword unequipped here
  await p.evaluate(() => { S.hp -= 7; save(); gearDrop('900100004'); gearEq('900100003'); });
  const before = await p.evaluate(() => ({ hp: S.hp, hpMax: D.hpMax, level: D.totalLevel, gp: S.coins.gp, spells: DATA.spells.length, gear: JSON.parse(JSON.stringify(GEAR)) }));
  check('at the table: one dagger dropped, the shortsword unequipped, 7 damage', before.gear[DAGGER] && before.gear[DAGGER].lost === 1 && before.gear[SWORD] && before.gear[SWORD].eq === false, before);
  await p.evaluate(() => { const real = compact; window.__real = real; compact = () => JSON.parse(JSON.stringify(window.__B)); window.__res = 'open';
    syncChoose({ data: { id: DATA.id } }).then(v => { window.__res = v; }); });
  await p.waitForSelector('.pkbox'); await pkNone(p); await pkTick(p, 'i:' + BOX);
  await shot(p, 'sync-pick-one-390-dark');
  await p.click('.pkbox [data-m="1"]'); await p.waitForFunction(() => window.__res !== 'open');
  const pick = await p.evaluate(() => { const v = window.__res; return v && { keys: [...v.keys], left: v.left, took: v.took, partAt: v.partAt, all: v.all, modal: !!document.querySelector('.modal') }; });
  check('syncChoose: only the item, with what\'s left out, the shortsword unequipped here among it (17 Nov) (no "replace values?" for a pick)', pick && pick.keys.join() === 'i:' + BOX && pick.left.length === 6 && pick.left.includes('Shortsword') && !pick.all && !!pick.partAt && !pick.modal, pick);
  const merged = await p.evaluate(pk => { const r = syncMerge({ data: { id: DATA.id } }, { keys: new Set(pk.keys), partAt: pk.partAt }); compact = window.__real; return r; }, pick);
  check('syncMerge: partAt set, syncedAt and D&D Beyond\'s time kept (so the nudge keeps asking)', merged.partAt === pick.partAt && merged.syncedAt === (await p.evaluate(() => DATA.syncedAt)) && merged.ddbModified === (await p.evaluate(() => DATA.ddbModified)), merged.partAt);
  check('Wild Magic: no features picked, so the surge table wasn\'t read again', await p.evaluate(() => ls.get(SURGE_KEY) === null));
  writeData(F, merged); await p.reload(); await p.waitForTimeout(900);
  const after = await p.evaluate(() => ({ hp: S.hp, hpMax: D.hpMax, level: D.totalLevel, gp: S.coins.gp, spells: DATA.spells.length, gear: JSON.parse(JSON.stringify(GEAR)),
    box: DATA.inventory.some(i => i.name.startsWith('Infernal')), rope: DATA.inventory.some(i => i.name === 'Rope'), daggers: DDB_INV.find(i => i.name === 'Dagger').qty, marker: ls.get(SKEY + '-part') }));
  check('after: the new item is in the inventory', after.box, after);
  check('after: nothing else changed (HP max, level, spells, coins), the rope is still there', after.hpMax === before.hpMax && after.level === before.level && after.spells === before.spells && after.gp === before.gp && after.rope && after.daggers === 2, [before, after]);
  check('after: the tracker kept its values (7 damage, the dropped dagger, the unequipped shortsword)', after.hp === before.hp && after.gear[DAGGER] && after.gear[DAGGER].lost === 1 && after.gear[SWORD] && after.gear[SWORD].eq === false, after);
  check('after: the tracker note was used once', after.marker === null, after.marker);
  await p.evaluate(() => document.querySelector('[data-tab="gear"]').click()); await p.waitForTimeout(300);
  check('after: Gear shows the Infernal Puzzle Box', await p.evaluate(() => /Infernal Puzzle Box/.test(document.querySelector('[data-panel="gear"]').textContent)));
  const still = await p.evaluate(b => syncRows(syncStored(), b).map(x => x.k), B);
  check('after: the left-out differences still show (dagger, rope, level, spells, coins; the shortsword unequipped here)', still.join() === ['i:' + DAGGER, 'i:' + ROPE, 'i:' + SWORD, 'level', 'spells', 'coins'].join(), still);

  // ── now the dagger (dropped here) and the coins, with the features: D&D Beyond wins for the dagger ──
  const m2 = await p.evaluate(([b, d]) => { const real = compact; compact = () => JSON.parse(JSON.stringify(b));
    const surge = { data: { id: DATA.id, classes: [] } };
    const r = syncMerge(surge, { keys: new Set(['i:' + d, 'coins', 'feats']), partAt: new Date().toISOString() }); compact = real; return { r, surge: ls.get(SURGE_KEY) }; }, [B, DAGGER]);
  check('Wild Magic: with the features picked, the surge table on this device is read again', m2.surge && 'sorc' in m2.surge && m2.surge.at > 0, m2.surge);
  writeData(F, m2.r); await p.reload(); await p.waitForTimeout(900);
  const a2 = await p.evaluate(() => ({ hp: S.hp, gp: S.coins.gp, dagger: (DATA.inventory.find(i => i.name === 'Dagger') || {}).qty, gear: JSON.parse(JSON.stringify(GEAR)), sGear: Object.keys(S.gear), dlost: S.gear['900100004:lost'] || 0, rope: DATA.inventory.some(i => i.name === 'Rope') }));
  check('a picked dagger change: D&D Beyond\'s 1 dagger, the local drop cleared (1 dagger, not 0; its facts set, not deleted)', a2.dagger === 1 && !(DAGGER in a2.gear) && !a2.dlost, a2);
  check('…the unpicked shortsword keeps its unequip, the unpicked rope (removed there) stays', a2.gear[SWORD] && a2.gear[SWORD].eq === false && a2.rope, a2);
  check('…Coins came in: the purse is D&D Beyond\'s 52 gp; the HP stays as played', a2.gp === 52 && a2.hp === before.hp, a2);

  // ── bring in all the rest: everything matches ──
  const rest = await p.evaluate(b => { const a = syncStored(), r = syncRows(a, b); const o = syncPart(a, b, new Set(r.map(x => x.k)));
    return { left: syncRows(o, b).filter(x => !x.gear).length, same: ['classes', 'hp', 'spells', 'currency', 'mods'].every(f => JSON.stringify(o[f]) === JSON.stringify(b[f])),
      inv: JSON.stringify(o.inventory.map(i => i.id).sort()) === JSON.stringify(b.inventory.map(i => i.id).sort()) }; }, B);
  check('bringing in all the rest: no differences left in the data (the shortsword\'s unequip here clears with the tracker, sync-gear-marks.js), the parts are D&D Beyond\'s', rest.left === 0 && rest.same && rest.inv, rest);
  check('no page errors', !p.errs.length, p.errs); await p.close2();

  // ── play changes stay (Menno, 4 Nov: Oil 7 → 6 on D&D Beyond while the sheet had HP 44/48 and used items) ──
  // Here: 5 damage and a Potion of Healing drunk at the table; D&D Beyond has 3 rations (not 4) and 10 more gold.
  const F4 = fixtureSheet('rogue-fighter', null, 'partial-sync-play');
  const r4 = await openSheet(browser, F4, 390, 'dark');
  await r4.evaluate(() => { S.hp -= 20; save(); useItem('Potion of Healing'); });   // 20: the potion (2d4+2) can't fill it back up
  await r4.waitForFunction(() => !fxBusy, null, { timeout: 8000 }).catch(() => {});   // the potion's roll has landed (quick rolls, 10 Nov)
  const RATIONS = '900100011';
  const B4 = await r4.evaluate(id => { const b = syncStored(); b.inventory.find(i => String(i.id) === id).qty = 3; b.currency.gp += 10; return b; }, RATIONS);
  const p4 = await r4.evaluate(() => ({ hp: S.hp, potion: (S.spent || {})['Potion of Healing'] || 0, n: changes().length, gp: S.coins.gp }));
  const choose = (b = B4) => r4.evaluate(b => { window.__real = window.__real || compact; compact = () => JSON.parse(JSON.stringify(b)); window.__res = 'open';
    syncChoose({ data: { id: DATA.id } }).then(v => { window.__res = v; compact = window.__real; }); }, b);
  await choose(); await r4.waitForSelector('.pkbox');
  check('play changes: the window says they stay unless picked', /Your play changes stay unless you pick something they belong to/.test(await r4.textContent('.pkintro')));
  await pkNone(r4); await pkTick(r4, 'i:' + RATIONS); await r4.click('.pkbox [data-m="1"]');
  await r4.waitForFunction(() => window.__res !== 'open');
  const q4 = await r4.evaluate(() => { const v = window.__res; return { keys: v && v.keys ? [...v.keys] : null, modal: !!document.querySelector('.modal') }; });
  check('picking only the rations (4 → 3): no "will be lost" question, straight through', q4.keys && q4.keys.join() === 'i:' + RATIONS && !q4.modal, q4);
  const m4 = await r4.evaluate(([b, k]) => { const real = compact; compact = () => JSON.parse(JSON.stringify(b)); const r = syncMerge({ data: { id: DATA.id } }, { keys: new Set(k), partAt: new Date().toISOString() }); compact = real; return r; }, [B4, q4.keys]);
  writeData(F4, m4); await r4.reload(); await r4.waitForTimeout(900);
  const a4 = await r4.evaluate(() => ({ hp: S.hp, potion: (S.spent || {})['Potion of Healing'] || 0, rations: DDB_INV.find(i => i.name === 'Rations').qty, gp: S.coins.gp, n: changes().length }));
  check('after: 3 rations; HP still 5 down, the potion still drunk, coins as played, the change list as before', a4.rations === 3 && a4.hp === p4.hp && a4.potion === 1 && a4.gp === p4.gp && a4.n === p4.n, [p4, a4]);
  // coins changed here too, then Coins picked: the question lists only the coin line; Go back returns to the window
  await r4.evaluate(() => { S.coins.gp -= 2; save(); });
  const B5 = Object.assign(JSON.parse(JSON.stringify(B4)), { inventory: B4.inventory.filter(i => String(i.id) !== ROPE) });   // and the rope gone there
  await choose(B5); await r4.waitForSelector('.pkbox'); await pkNone(r4); await pkTick(r4, 'coins'); await r4.click('.pkbox [data-m="1"]');
  await r4.waitForSelector('.modal .chlist');
  const lost = await r4.evaluate(() => ({ title: document.querySelector('.modal h3').textContent, lines: [...document.querySelectorAll('.modal .chlist li')].map(l => l.firstChild.textContent) }));
  check('picking Coins with coins spent here: "Replace 1 value?" listing only the coins, not HP or the potion', /Replace 1 value/.test(lost.title) && lost.lines.length === 1 && /gp|coin|Gold/i.test(lost.lines[0]), lost);
  await r4.mouse.move(0, 0); await r4.waitForTimeout(300); await shot(r4, 'sync-pick-lost-390-dark');
  await r4.click('.modal [data-m="0"]'); await r4.waitForSelector('.pkbox');
  check('Go back: the pick window again, Coins still the only tick', await r4.evaluate(() => [...document.querySelectorAll('.pkbox [data-pk]:checked')].map(x => x.dataset.pk).join() === 'coins'));
  // everything: the full sync still warns about all the play changes, as before
  await pkAll(r4); await r4.click('.pkbox [data-m="1"]'); await r4.waitForSelector('.modal h3');
  const full = await r4.evaluate(() => ({ title: document.querySelector('.modal h3').textContent, n: changes().length }));
  check('Bring in all: the "Replace N values?" for every play change, as before', new RegExp('Replace ' + full.n + ' values').test(full.title) && full.n >= 3, full);
  await r4.click('.modal [data-m="1"]'); await r4.waitForFunction(() => window.__res !== 'open');
  check('…Replace: a full sync (everything, the tracker starts over)', await r4.evaluate(() => window.__res && window.__res.all === true));
  check('play changes: no page errors', !r4.errs.length, r4.errs); await r4.close2();

  // ── after Clear on the change list (review M2): what comes in never shows as a change to type into D&D Beyond ──
  const F6 = fixtureSheet('rogue-fighter', null, 'partial-sync-clear');
  const c6 = await openSheet(browser, F6, 390, 'dark');
  await c6.evaluate(() => { S.hp -= 4; S.coins.gp -= 1; save(); S.base = snapshotBase(); S.baseAt = Date.now(); save(); });
  check('Clear: the change list is empty', await c6.evaluate(() => changes().length === 0));
  const B6 = await c6.evaluate(r => { const b = syncStored(); b.currency.gp += 10; b.hp.base += 5; b.inventory = b.inventory.filter(i => String(i.id) !== r); return b; }, ROPE);
  const rows6 = await c6.evaluate(b => syncRows(syncStored(), b), B6);
  check('HP played here, D&D Beyond only raised the HP max: the level line doesn\'t start HP over (#95: that is Usage\'s Hit points), and says what it brings', !/start over/.test((rows6.find(r => r.k === 'level') || {}).d) && /hit dice and XP/.test((rows6.find(r => r.k === 'level') || {}).inc) && !rows6.some(r => r.k === 'hp'), rows6);
  const m6 = await c6.evaluate(b => { const real = compact; compact = () => JSON.parse(JSON.stringify(b)); const r = syncMerge({ data: { id: DATA.id } }, { keys: new Set(['coins', 'level']), partAt: new Date().toISOString() }); compact = real; return r; }, B6);
  writeData(F6, m6); await c6.reload(); await c6.waitForTimeout(900);
  const a6 = await c6.evaluate(() => ({ n: changes().map(c => c.t), gp: S.coins.gp, hp: S.hp, max: D.hpMax }));
  check('after Clear, Coins + Level brought in: the change list stays empty (D&D Beyond\'s new gold and HP max aren\'t "changes"); the 4 damage taken here stays (#95)', a6.n.length === 0 && a6.gp === 52 && a6.hp === a6.max - 4, a6);
  // containers (review L2): a picked item whose bag wasn't picked falls out to the main pack; so do the contents of a
  // picked removed bag
  const l2 = await c6.evaluate(() => { const a = syncStored(), BAG = 900100009, ROPE = 900100010, ROD = 900100060;
    const b = JSON.parse(JSON.stringify(a)), bag2 = Object.assign({}, a.inventory.find(i => i.id === BAG), { id: ROD, name: 'Chest', isContainer: true });
    b.inventory.push(bag2); b.inventory.find(i => i.id === ROPE).cont = ROD; b.inventory.find(i => i.id === ROPE).inPack = true;
    const o1 = syncPart(a, b, new Set(['i:' + ROPE])), r1 = o1.inventory.find(i => i.id === ROPE);
    const a2 = JSON.parse(JSON.stringify(a)); a2.inventory.find(i => i.id === ROPE).cont = BAG; a2.inventory.find(i => i.id === ROPE).inPack = true;
    const b2 = JSON.parse(JSON.stringify(a2)); b2.inventory = b2.inventory.filter(i => i.id !== BAG);
    const o2 = syncPart(a2, b2, new Set(['i:' + BAG])), r2 = o2.inventory.find(i => i.id === ROPE);
    return { r1: [r1.cont, r1.inPack], r2: [r2.cont, r2.inPack], bag: o2.inventory.some(i => i.id === BAG) }; });
  check('containers: a picked rope whose new chest wasn\'t picked, and the rope in a picked removed backpack, fall out to the main pack', l2.r1[0] === undefined && l2.r1[1] === false && l2.r2[0] === undefined && l2.r2[1] === false && !l2.bag, l2);
  check('after Clear: no page errors', !c6.errs.length, c6.errs); await c6.close2();
  // an older stored format (review L3): a sync of some parts keeps its version, so the "sync for new details" hint stays
  const c7 = await openSheet(browser, fixtureSheet('rogue-fighter', d => { d.v = 3; }, 'partial-sync-v3'), 390, 'dark');
  const v7 = await c7.evaluate(() => { const a = syncStored(), b = syncStored(); b.currency.gp += 1; b.inventory.pop(); return { stored: a.v, out: syncPart(a, b, new Set(['coins'])).v, vFrom: 'vFrom' in a }; });
  check('older format: the stored copy keeps v 3 through a sync of some parts', v7.stored === 3 && v7.out === 3 && !v7.vFrom, v7);
  await c7.close2();

  // ── light: the window at 390 px ──
  const pl = await openSheet(browser, fixtureSheet('rogue-fighter', null, 'partial-sync-light'), 390, 'light');
  await pl.evaluate(b => { syncPickBox(syncRows(syncStored(), b)); }, ddbSide(await pl.evaluate(() => syncStored())));
  await pl.waitForSelector('.pkbox'); await pkTick(pl, 'level'); await pkTick(pl, 'spells'); await pkOpen(pl, 'usage');
  check('light: Level and Spells unticked: "Bring in 2 of 6"', (await pl.textContent('.pkbox [data-m="1"]')).trim() === 'Bring in 2 of 6');
  await pl.mouse.move(0, 0); await pl.waitForTimeout(500); await shot(pl, 'sync-pick-390-light');
  check('light: no page errors', !pl.errs.length, pl.errs); await pl.close2();

  // ── claude.ai: Pull with a pick (the Claude app's browser and the artifact save are stand-ins) ──
  const F3 = fixtureSheet('rogue-fighter', null, 'partial-sync-claude');
  const q = await openSheet(browser, F3, 390, 'dark');
  await q.evaluate(B2 => {
    const raw = JSON.stringify({ id: 1, success: true, data: { id: DATA.id } });
    window.__real = compact; compact = () => JSON.parse(JSON.stringify(B2));
    const mcp = { listTools: async () => ({ servers: [1] }), callTool: async (srv, tool) => tool === 'preview_start' ? { content: [{ type: 'text', text: 'tabId: t1' }] } : tool === 'get_page_text' ? { content: [{ type: 'text', text: raw }] } : {} };
    window.claude = { use: async n => n === 'mcp' ? mcp : n === 'artifact' ? { publish: async html => { window.__doc = html; } } : null };
    window.__doc = null; pull();
  }, ddbSide(await q.evaluate(() => syncStored())));
  await q.waitForSelector('.pkbox'); await pkNone(q); await pkTick(q, 'i:' + BOX); await q.click('.pkbox [data-m="1"]');
  await q.waitForFunction(() => window.__doc !== null, null, { timeout: 5000 }).catch(() => {});
  const doc = await q.evaluate(() => { const m = (window.__doc || '').match(/<script id="trial-brute-data" type="application\/json">([\s\S]*?)<\/script>/); const d = m ? JSON.parse(m[1]) : null;
    return d && { box: d.inventory.some(i => i.name.startsWith('Infernal')), rope: d.inventory.some(i => i.name === 'Rope'), gp: d.currency.gp, level: d.classes.map(c => c.level).join(), part: !!d.partAt, msg: document.querySelector('#syncmsg') && document.querySelector('#syncmsg').textContent }; });
  check('claude.ai Pull: the republished page has the new item and nothing else new (rope, 42 gp, levels 3/3)', doc && doc.box && doc.rope && doc.gp === 42 && doc.level === '3,3' && doc.part, doc);
  // Cancel in the pick window: nothing published, "Sync cancelled."
  await q.evaluate(() => { window.__doc = null; pull(); }); await q.waitForSelector('.pkbox'); await q.click('.pkbox [data-m="0"]'); await q.waitForTimeout(300);
  check('claude.ai Pull, Cancel: nothing published, "Sync cancelled."', await q.evaluate(() => window.__doc === null && /Sync cancelled/.test((document.querySelector('#syncmsg') || {}).textContent || '')));
  check('claude.ai: no page errors', !q.errs.length, q.errs); await q.close2();
});
