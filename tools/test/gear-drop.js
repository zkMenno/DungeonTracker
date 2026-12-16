// Dropping and unequipping D&D Beyond's items on the Gear tab (S.gear, engine §2 / §11; Menno, 3 Nov: "my spare dagger
// got thrown in a lava river"). Dungeon Tracker never writes to D&D Beyond, so these are play state over its items:
// drop one of a stack and the last one, Lost or left behind with Get it back, unequip / equip a weapon (attacks), armour,
// a shield and a magic item (AC from the items, the cloak's bonus), attunement, carried weight, item charges, the change
// list, a reload, a sync where D&D Beyond changed the item (its numbers win, the local change goes), junk in a saved
// tracker, and a shared (read-only) sheet that shows the result without buttons.
// H13-1 (Menno, 8 Dec): Drop and Equip / Stow act at once and their toast carries Undo (until then they asked first in
// the confirm box, 4 Nov); a row's buttons sit in a group on the right, on the title's line (Menno, 8 Nov and 8 Dec):
// (since #800, 10 Dec: the one-tap action and Edit; Drop and Equip / Stow in Edit's menu), every group on the row's right edge, a long title cut with "…" (320
// and 390 px, all eight looks, light and dark; 1100 px), no item token in the rows, Attune under the name; and
// every item's name opens its tooltip: D&D Beyond's own description kept by compact() as plain text (v5, cut at
// the per-item cap), a homebrew item, an item added here, and a sheet saved before v5 (its facts and a sync note);
// an item named like a spell (Shield, Light) opens its own bubble on the Gear tab and in Lost or left behind, while
// the Spells tab keeps the spell's (screenshots gear-shield-item-tip-390-*).
// Uses an invented variant of the rogue-fighter fixture (Pip Marrowby): its two daggers equipped, plus a shield, an
// attuned Cloak of Protection (+1 AC and saves) and a Wand of Magic Missiles with charges. Never real players' data:
// the item descriptions here are invented too, never the publisher's.
// Run: node tools/test/gear-drop.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
// Screenshots (390 px, dark and light): $GEAR_SHOTS, else $OUT.
const fs = require('fs'), path = require('path');
const { viaMenu, check, withBrowser, openSheet, fixtureSheet, OUT, url, WEB } = require('./lib');
// the web app's looks (☰ → Theme): the page has them, setLook adds the style sheet again (harmless) and picks one
const SKINS = path.join(WEB, 'engine', 'skins.css');
const LOOKS = [...new Set((fs.readFileSync(SKINS, 'utf8').match(/data-skin=([a-z-]+)/g) || []).map(x => x.slice(10)))];
const setLook = async (p, look) => { if (!p._skins) { await p.addStyleTag({ path: SKINS }); p._skins = true; }
  await p.evaluate(l => { document.documentElement.dataset.skin = l; }, look); await p.waitForTimeout(80); };
const SHOTS = process.env.GEAR_SHOTS || OUT; fs.mkdirSync(SHOTS, { recursive: true });
const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false });
const DAGGER = '900100004', SWORD = '900100003', LEATHER = '900100001', SHIELD = '900100020', CLOAK = '900100021', WAND = '900100022', ROPE = '900100010';
// the variant: daggers equipped; shield, cloak and wand added (ids and definition ids invented)
const variant = d => {
  d.inventory.find(i => String(i.id) === DAGGER).equipped = true;
  const base = { defId: null, attune: false, attuned: false, type: null, sub: null, inPack: false, isContainer: false, magic: false, rarity: null, bundle: 1, damage: null, dmgType: null, props: [],
    range: null, longRange: null, attackType: null, category: null, ac: null, armorType: null, stealthDis: false, base: null, bonus: 0, xdmg: [], uses: null, text: '' };
  d.inventory.push(Object.assign({}, base, { id: +SHIELD, defId: 900200020, name: 'Shield', type: 'Shield', filter: 'Armor', qty: 1, equipped: true, weight: 6, ac: 2, armorType: 4 }),
    Object.assign({}, base, { id: +CLOAK, defId: 900200021, name: 'Cloak of Protection', type: 'Wondrous item', filter: 'Wondrous item', qty: 1, equipped: true, attune: true, attuned: true, magic: true, rarity: 'Uncommon', weight: 1, text: '+1 to AC and saving throws.' }),
    Object.assign({}, base, { id: +WAND, defId: 900200022, name: 'Wand of Magic Missiles', type: 'Wand', filter: 'Wand', qty: 1, equipped: false, magic: true, rarity: 'Uncommon', weight: 1, uses: { max: 7, used: 2 }, text: 'Expend charges to cast Magic Missile.' }));
  d.mods.push({ src: 'item', type: 'bonus', sub: 'armor-class', value: 1, fixed: null, dice: null, comp: 900200021, statId: null, label: 'Armor Class' },
    { src: 'item', type: 'bonus', sub: 'saving-throws', value: 1, fixed: null, dice: null, comp: 900200021, statId: null, label: 'Saving Throws' });
};
withBrowser(async browser => {
  const F = fixtureSheet('rogue-fighter', variant, 'gear-drop');
  // what the tests read from the sheet: attacks on the Combat tab, AC, a save, carried kg, attuned count, counters, list
  const look = p => p.evaluate(() => ({
    dagger: (DATA.inventory.find(i => i.name === 'Dagger') || {}).qty || 0,
    attacks: [...document.querySelectorAll('[data-panel="combat"] .atk .t')].map(x => x.textContent.replace(/^[★☆]/, '').trim()),
    ac: D.ac, dexSave: D.saves.find(s => s.a === 'dex').bonus, lb: Math.round(carriedLb() * 100) / 100, attuned: attuneCount(),
    wand: RES.some(r => r.key === 'i_wand-of-magic-missiles'), lost: [...document.querySelectorAll('.lostcard .item .iname')].map(x => x.textContent),
    ch: changes().map(c => c.t), gear: JSON.parse(JSON.stringify(GEAR)) }));   // GEAR: S.gear as records { id: {q, e, lost?, eq?} }
  const gearTab = p => p.evaluate(() => document.querySelector('[data-tab="gear"]').click()).then(() => p.waitForTimeout(250));
  // a gear button; Drop and Equip / Stow act at once, with Undo in their toast (H13-1, Menno 8 Dec; they asked first
  // until then)
  const tap = async (p, act, k) => { await viaMenu(p, '[data-act="'+act+'"][data-k="'+k+'"]'); await p.waitForTimeout(250); };
  // where each gear row's buttons sit: acts (their data-act / class, left to right), gap (row's right edge − the last
  // button's right edge), below (the group starts under the name), beside (right of the name and its text), h (smallest height), at (the Attune button: under
  // the name, at its left edge (the item picture's, on a row that has one), and not in the group)
  const layout = p => p.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] .item.gr')].filter(r => r.querySelector('.gearctl .btn') && r.offsetParent).map(r => {
    const n = r.querySelector('.iname').getBoundingClientRect(), bs = [...r.querySelectorAll('.gearctl .btn')], b0 = bs[0].getBoundingClientRect(), bl = bs[bs.length - 1].getBoundingClientRect();
    const at = r.querySelector('.chipline .gat'), ar = at && at.getBoundingClientRect(), ic = [...r.querySelectorAll('.itic')].find(x => x.offsetParent && x.getBoundingClientRect().width);
    return { name: r.querySelector('.iname').textContent, acts: bs.map(x => x.dataset.act || (x.classList.contains('rollbtn') ? 'roll' : '?')),
      gap: Math.round(r.getBoundingClientRect().right - bl.right), below: b0.top >= n.bottom - 2, beside: b0.left >= r.querySelector('.n').getBoundingClientRect().right - 1, h: Math.min(...[...r.querySelectorAll('.gearctl .btn,.chipline .gat')].map(x => x.getBoundingClientRect().height)),
      at: !at ? null : { inGroup: !!r.querySelector('.gearctl .gat'), under: ar.top >= n.bottom - 2, dx: Math.round(ar.left - (ic ? ic.getBoundingClientRect().left : n.left)) } }; }));
  // the order rule: Drop first (when there is one), Equip / Unequip last (when there is one); right edge within 1 px
  const tidy = r => (!r.acts.includes('geardrop') || r.acts[0] === 'geardrop') && (!r.acts.includes('geareq') || r.acts[r.acts.length - 1] === 'geareq')
    && Math.abs(r.gap) <= 1 && r.h >= 44 && (!r.at || (!r.at.inGroup && r.at.under));

  const p = await openSheet(browser, F, 390, 'dark');
  await gearTab(p);
  const a = await look(p);
  check('start: daggers ×2 equipped, in the attacks; shield, cloak and wand counted', a.dagger === 2 && a.attacks.some(t => /^Dagger/.test(t)) && a.attuned === 1 && a.wand, a);
  check('every D&D Beyond row has a Drop button with the item in its label', await p.evaluate(() => {
    const b = document.querySelector('[data-act="geardrop"][data-k="900100004"]'); return !!b && b.getAttribute('aria-label') === 'Drop one Dagger' && b.textContent === 'Drop'; }));
  check('buttons are at least 44 px tall at 390 px', await p.evaluate(() => [...document.querySelectorAll('.gearctl .btn')].every(b => b.getBoundingClientRect().height >= 44)));
  check('no sideways scroll at 390 px', await p.evaluate(() => document.documentElement.scrollWidth <= 390));
  {
    const l = await layout(p);
    check('390 px: every row\'s buttons are a group on its right edge, Drop first and Equip / Unequip last', l.length >= 10 && l.every(tidy), l.filter(r => !tidy(r)));
    // (H13-1, Menno 8 Dec: "the drop / unequip buttons should just be right next to the item title. Item title can get
    // cut off": every row, a long name too, keeps its buttons on the title's line)
    check('390 px: every row\'s buttons sit on its title\'s line, a long name (Wand of Magic Missiles) too', l.every(r => !r.below) && l.some(r => r.name === 'Wand of Magic Missiles'), l.filter(r => r.below));
    check('390 px: no item token in the rows (the painting is in the tooltip only, H13-1)', await p.evaluate(() => !document.querySelector('[data-panel="gear"] .item.gr .itic, [data-panel="combat"] .atk .itic')));
  }

  // ── Drop and Stow act at once; their toast has Undo (H13-1, Menno 8 Dec) ──
  await viaMenu(p, '[data-act="geardrop"][data-k="'+DAGGER+'"]'); await p.waitForTimeout(250);
  const ut = await p.evaluate(() => { const t = document.querySelector('.toast.geartoast'), u = t && t.querySelector('.gundo');
    return { box: !!document.querySelector('.modal.confirm'), text: t && t.querySelector('span').textContent, undo: u && u.textContent, label: u && u.getAttribute('aria-label'), h: u && u.getBoundingClientRect().height,
      right: !!u && u.getBoundingClientRect().left > t.querySelector('span').getBoundingClientRect().right - 1 }; });
  check('Drop on a dagger of two: no confirm box, one gone at once, a toast "One Dagger dropped." with Undo on its right (44 px)', !ut.box && (await look(p)).dagger === 1 && ut.text === 'One Dagger dropped.' && ut.undo === 'Undo' && ut.label === 'Undo: One Dagger dropped.' && ut.h >= 44 && ut.right, ut);
  await p.waitForTimeout(200); await shot(p, 'gear-undo-toast-390-dark');
  await p.click('.toast.geartoast .gundo'); await p.waitForTimeout(250);
  { const x = await look(p); check('Undo: both daggers back, nothing lost, nothing on the change list, the toast gone', x.dagger === 2 && !x.lost.length && !x.ch.length && !Object.keys(x.gear).length && !(await p.$('.toast.geartoast')), x); }
  await viaMenu(p, '[data-act="geareq"][data-k="'+SWORD+'"]'); await p.waitForTimeout(250);
  check('Unequip the shortsword: out of the attacks at once, toast "Shortsword unequipped." with Undo (renamed from Stow, Menno 16 Dec)', !(await look(p)).attacks.some(t => /^Shortsword/.test(t)) && await p.evaluate(() => document.querySelector('.toast.geartoast span').textContent === 'Shortsword unequipped.' && !!document.querySelector('.toast.geartoast .gundo')));
  await p.click('.toast.geartoast .gundo'); await p.waitForTimeout(250);
  { const x = await look(p); check('Undo: the shortsword equipped again, no toast of its own, nothing on the change list', x.attacks.some(t => /^Shortsword/.test(t)) && !x.ch.length && !(await p.$('.toast.geartoast')), x); }
  // keyboard only: focus the rope's Drop, Enter
  await p.focus('.gedit[data-gk="d'+ROPE+'"]'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  await p.focus('[data-act="geardrop"][data-k="'+ROPE+'"]'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  check('keyboard: Enter on the Rope\'s Drop drops it, no box', (await look(p)).lost.includes('Rope') && !(await p.$('.modal.confirm')));
  await p.evaluate(() => { document.querySelector('.lostcard').open = true; }); await p.waitForTimeout(100);
  await p.click('[data-act="gearback"][data-k="'+ROPE+'"]'); await p.waitForTimeout(250);
  check('Get it back (for anything dropped earlier): the rope is back at once', !(await p.$('.modal.confirm')) && !(await look(p)).lost.length && !(await look(p)).ch.length);
  await p.evaluate(() => { document.querySelectorAll('.toast.geartoast').forEach(t => t.remove()); lostOpen = false; });   // (the fold starts closed again below)

  // ── drop one of two daggers, then the last ──
  await tap(p, 'geardrop', DAGGER);
  const b = await look(p);
  check('drop one dagger of two: one left, still in the attacks', b.dagger === 1 && b.attacks.some(t => /^Dagger/.test(t)), b);
  check('…weight down by the dagger (1 lb)', Math.abs(a.lb - b.lb - 1) < 0.01, [a.lb, b.lb]);
  check('…on the change list as "Dagger 2 → 1"', b.ch.includes('Dagger 2 → 1'), b.ch);
  check('…and in Lost or left behind (×1)', b.lost.includes('Dagger') && await p.evaluate(() => document.querySelector('.lostcard .qty').textContent === '×1'), b.lost);
  check('a short note says what happened', await p.evaluate(() => /Dagger dropped|One Dagger dropped/.test((document.querySelector('.toast.geartoast') || {}).textContent || '')));
  await p.evaluate(() => document.querySelector('[data-act="geardrop"][data-k="900100004"]').scrollIntoView({ block: 'center' }));
  await shot(p, 'gear-actions-390-dark');
  await tap(p, 'geardrop', DAGGER);
  const c = await look(p);
  check('drop the last dagger: gone from the gear and the attacks', c.dagger === 0 && !c.attacks.some(t => /^Dagger/.test(t)) && !(await p.$('[data-act="geardrop"][data-k="'+DAGGER+'"]')), c);
  check('…listed under Lost or left behind ×2, folded', c.lost.includes('Dagger') && await p.evaluate(() => !document.querySelector('.lostcard').open && document.querySelector('.lostcard .qty').textContent === '×2'));
  check('…change list says to remove it on D&D Beyond', c.ch.includes('Dagger: dropped') && await p.evaluate(() => changes().some(x => x.where === 'Inventory → Dagger: remove it')), c.ch);
  await p.click('.lostcard > summary'); await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelector('.lostcard').scrollIntoView({ block: 'center' }));
  check('the open fold says it is this sheet only, once', await p.evaluate(() => document.querySelectorAll('.lostcard .gearnote').length === 1 && /Dungeon Tracker only/.test(document.querySelector('.lostcard .gearnote').textContent)));
  await shot(p, 'gear-lost-fold-390-dark');
  // Get it back, one at a time; the fold stays open between taps
  await tap(p, 'gearback', DAGGER);
  check('Get one back: one dagger back, back in the attacks, fold still open', await p.evaluate(() => DATA.inventory.find(i => i.name === 'Dagger').qty === 1 && D.weapons.some(w => w.name === 'Dagger' && w.equipped) && document.querySelector('.lostcard').open));
  await tap(p, 'gearback', DAGGER);
  const d = await look(p);
  check('Get it back: both daggers back, fold gone, nothing on the change list, weight as before', d.dagger === 2 && !d.lost.length && !d.ch.length && d.lb === a.lb && !Object.keys(d.gear).length, d);

  // ── unequip and equip ──
  await tap(p, 'geareq', SWORD);
  let e = await look(p);
  check('unequip the shortsword: out of the attacks, chip says spare, button says Equip', !e.attacks.some(t => /^Shortsword/.test(t)) && await p.evaluate(() => { const b = document.querySelector('[data-act="geareq"][data-k="900100003"]'); return b.textContent === 'Equip' && b.getAttribute('aria-label') === 'Equip Shortsword'; }), e.attacks);
  check('…the change list says to untick Equipped, and the tracker-only note shows', e.ch.includes('Unequip Shortsword') && await p.evaluate(() => !!document.querySelector('[data-panel="gear"] .gearnote')), e.ch);
  await tap(p, 'geareq', SWORD);
  e = await look(p);
  check('equip it again: back in the attacks, no local change left', e.attacks.some(t => /^Shortsword/.test(t)) && !Object.keys(e.gear).length && !e.ch.length, e);
  // armour: the sheet works AC out from the equipped items (derive, §1), so it follows
  await tap(p, 'geareq', SHIELD); const f1 = await look(p);
  check('unequip the shield: AC −2', f1.ac === a.ac - 2, [a.ac, f1.ac]);
  await tap(p, 'geareq', LEATHER); const f2 = await look(p);
  check('take off the leather armour too: AC −1 more (11 + DEX → 10 + DEX)', f2.ac === a.ac - 3, [a.ac, f2.ac]);
  await tap(p, 'geareq', CLOAK); const f3 = await look(p);
  check('unequip the Cloak of Protection: its +1 to AC and saves goes, still attuned', f3.ac === a.ac - 4 && f3.dexSave === a.dexSave - 1 && f3.attuned === 1, [a, f3]);
  check('the AC tile shows the new AC', await p.evaluate(ac => { const t = document.querySelector('.vt[data-term="Armour Class"] .v'); return !!t && t.textContent.trim() === String(ac); }, f3.ac));
  for (const k of [SHIELD, LEATHER, CLOAK]) await tap(p, 'geareq', k);
  check('all three back on: AC as before', (await look(p)).ac === a.ac);
  // drop the attuned cloak: attunement and its bonus go; get it back
  await tap(p, 'geardrop', CLOAK); const g1 = await look(p);
  check('drop the attuned cloak: "Attuned to 0", its +1 AC gone', g1.attuned === 0 && g1.ac === a.ac - 1, g1);
  await tap(p, 'gearback', CLOAK);
  check('get it back: attuned again, AC as before', (await look(p)).attuned === 1 && (await look(p)).ac === a.ac);
  // a wand with charges: its counter goes with it and comes back with its count
  await p.evaluate(() => { S['i_wand-of-magic-missiles'] = 4; save(); });
  await tap(p, 'geardrop', WAND);
  check('drop the wand: its charge counter goes', !(await look(p)).wand);
  await tap(p, 'gearback', WAND);
  check('get it back: the counter is back with 4 used', await p.evaluate(() => RES.some(r => r.key === 'i_wand-of-magic-missiles') && S['i_wand-of-magic-missiles'] === 4));
  // a consumable: dropping counts on top of what was eaten, on one quantity line
  await p.evaluate(() => { useItem('Rations'); });
  await tap(p, 'geardrop', '900100011');
  check('rations: eat one, drop one → 2 left of 4, one change line "Rations 4 → 2"', await p.evaluate(() => itemLeft('Rations') === 2 && changes().filter(c => c.what === 'Rations').length === 1 && changes().some(c => c.t === 'Rations 4 → 2')), await p.evaluate(() => changes().map(c => c.t)));
  await tap(p, 'gearback', '900100011'); await p.evaluate(() => { S.spent = {}; save(); render(); });

  // ── light theme screenshots ──
  const pl = await openSheet(browser, F, 390, 'light');
  await gearTab(pl);
  await tap(pl, 'geardrop', DAGGER); await tap(pl, 'geareq', SWORD);
  await pl.evaluate(() => document.querySelector('[data-act="geardrop"][data-k="900100004"]').scrollIntoView({ block: 'center' }));
  await pl.waitForTimeout(3600);   // the toast fades first
  await shot(pl, 'gear-actions-390-light');
  await tap(pl, 'geardrop', DAGGER);
  await pl.click('.lostcard > summary'); await pl.waitForTimeout(200);
  await pl.evaluate(() => document.querySelector('.lostcard').scrollIntoView({ block: 'center' }));
  await pl.waitForTimeout(3600);
  await shot(pl, 'gear-lost-fold-390-light');
  check('light: no page errors', !pl.errs.length, pl.errs); await pl.close2();

  // ── a reload keeps it ──
  await p.waitForTimeout(3600);
  await tap(p, 'geardrop', DAGGER); await tap(p, 'geareq', SWORD); await tap(p, 'geardrop', ROPE);
  await p.reload(); await p.waitForTimeout(900); await gearTab(p);
  const h = await look(p);
  check('after a reload: one dagger, the rope in Lost or left behind, the shortsword still unequipped', h.dagger === 1 && h.lost.includes('Rope') && h.lost.includes('Dagger') && !h.attacks.some(t => /^Shortsword/.test(t)), h);
  await p.waitForTimeout(3600);
  await shot(p, 'gear-after-reload-390-dark');

  // ── a sync: D&D Beyond now lists 1 dagger (removed there too) and no rope; the shortsword is as it was ──
  const src = fs.readFileSync(F, 'utf8'), m = src.match(/(<script id="trial-brute-data" type="application\/json">)([\s\S]*?)(<\/script>)/), data = JSON.parse(m[2]);
  data.syncedAt = new Date().toISOString(); data.inventory.find(i => String(i.id) === DAGGER).qty = 1; data.inventory = data.inventory.filter(i => String(i.id) !== ROPE);
  fs.writeFileSync(F, src.replace(m[0], () => m[1] + JSON.stringify(data) + m[3]));
  const before = await p.evaluate(() => syncSummary());
  await p.reload(); await p.waitForTimeout(900); await gearTab(p);
  const s = await look(p);
  check('sync: D&D Beyond\'s new dagger count wins, the local drop is cleared (1 dagger, not 0)', s.dagger === 1 && !(DAGGER in s.gear), s);
  check('sync: the rope (gone from D&D Beyond) loses its local change, nothing left in the fold', !(ROPE in s.gear) && !s.lost.length, s);
  check('sync: the shortsword follows D&D Beyond again, equipped (any sync clears marks made here; Menno, 17 Nov)', !(SWORD in s.gear) && s.attacks.some(t => /^Shortsword/.test(t)), s);
  check('sync: the "what changed" card names the gear D&D Beyond took over', await p.evaluate(b => syncDiff(b, syncSummary()).some(l => /^Dropped, unequipped or attuned here, now as D&D Beyond has it: .*Dagger/.test(l) && /Rope/.test(l)), before));

  // ── junk in a saved or incoming tracker ──
  // (S.gear is flat, "<id>:<fact>"; parsed from text so "__proto__" is a plain key, as it would be from storage)
  const n = await p.evaluate(() => ({
    junk: normalizeState({ gear: JSON.parse('{"900100004:lost":99,"900100004:q":1,"900100004:e":true,"nope:lost":1,"nope:q":1,"nope:e":false,"900100003:lost":-5,"900100003:eq":"yes","900100003:q":1,"900100003:e":true,'
      + '"900100013":"junk","900100011:lost":"abc","900100011:q":4,"900100011:e":false,"900100009:lost":1.7,"900100009:q":1,"900100009:e":false,"900100009:extra":"<b>","__proto__:lost":1,"__proto__":{"polluted":1},"constructor:q":1}') }).gear,
    notMap: normalizeState({ gear: ['x'] }).gear, str: normalizeState({ gear: 'x' }).gear, clean: ({}).polluted === undefined && ({}).lost === undefined }));
  check('normalizeState: unknown ids and junk dropped, counts clamped to 0..quantity (a 0 kept: it is a change too), no stray fields, nothing polluted', n.clean && JSON.stringify(n.junk) === JSON.stringify({ '900100003:q': 1, '900100003:e': true, '900100003:lost': 0, '900100004:q': 1, '900100004:e': true, '900100004:lost': 1,
    '900100009:q': 1, '900100009:e': false, '900100009:lost': 1, '900100011:q': 4, '900100011:e': false, '900100011:lost': 0 }), n);
  check('normalizeState: a record from an older test build ({ id: {q, e, lost} }) is read as facts', await p.evaluate(() => JSON.stringify(normalizeState({ gear: { '900100009': { q: 1, e: false, lost: 1 } } }).gear) === JSON.stringify({ '900100009:q': 1, '900100009:e': false, '900100009:lost': 1 })));
  check('a sync starts over with only the facts that change something', await p.evaluate(() => { const was = GEAR; GEAR = gearEff({ '900100009:q': 1, '900100009:e': false, '900100009:lost': 1, '900100003:q': 1, '900100003:e': true, '900100003:lost': 0, '900100003:eq': true });
    const f = freshState().gear; GEAR = was; return JSON.stringify(f) === JSON.stringify({ '900100009:q': 1, '900100009:e': false, '900100009:lost': 1 }); }));
  check('normalizeState: a non-map gear becomes empty', JSON.stringify(n.notMap) === '{}' && JSON.stringify(n.str) === '{}', n);
  check('normalizeState: an old tracker without gear still loads', await p.evaluate(() => { const s = normalizeState({ hp: 5 }); return s.hp === 5 && s.gear && typeof s.gear === 'object'; }));
  check('no page errors', !p.errs.length, p.errs); await p.close2();

  // ── after the independent review (3 Nov): odd trackers, two devices, edge entries ──
  // A second variant: a spare dagger as its own D&D Beyond entry, and a javelin D&D Beyond lists with none.
  const F2 = fixtureSheet('rogue-fighter', d2 => { variant(d2); const dg = d2.inventory.find(i => String(i.id) === DAGGER);
    d2.inventory.push(Object.assign({}, dg, { id: 900100030, qty: 1, equipped: false }), Object.assign({}, dg, { id: 900100031, name: 'Javelin', type: 'Javelin', base: 'Javelin', qty: 0, equipped: true, damage: '1d6' })); }, 'gear-drop-2');
  {
    const q = await openSheet(browser, F2, 390, 'dark'); await gearTab(q);
    // M1: junk in the change list's snapshot (S.base) from the db or a Move code: cleaned, and the list still works
    const m1 = await q.evaluate(() => { const r = JSON.parse(JSON.stringify(S)); r.base = { gear: { 'x': 1, '900100004:lost': 'z', '900100004:q': [1] }, spent: 5, hd: 'no' };
      const n2 = normalizeState(r); let ok1 = true; S.base = { hp: S.hp };   // and a raw base without coins or hit dice (an older Clear)
      try { changes(); paintRes(); } catch (e) { ok1 = String(e); }
      S.base = n2.base; let ok2 = true; try { changes(); paintRes(); } catch (e) { ok2 = String(e); }
      delete S.base; return { base: n2.base, ok1, ok2 }; });
    check('odd base: normalizeState cleans its gear and maps', JSON.stringify(m1.base.gear) === '{}' && JSON.stringify(m1.base.spent) === '{}' && JSON.stringify(m1.base.hd) === '{}', m1);
    check('odd base: the change list and repaint don\'t throw (with junk, and with no coins or hit dice)', m1.ok1 === true && m1.ok2 === true, m1);
    // Two devices, both offline from a common base, merged fact by fact (mergeState, §3; reviews of 3 and 4 Nov).
    // side(): base with some facts changed by one device at time t. D = the equipped daggers (×2), A = the arrows (×20).
    const m2 = await q.evaluate(() => {
      const D = '900100004', A = '900100006', T0 = Date.now(), T = T0 + 5000;
      const mkBase = g => { const x = JSON.parse(JSON.stringify(S)); x.gear = g; x.at = Object.assign({}, x.at); x.by = Object.assign({}, x.by);
        Object.keys(g).forEach(k => { x.at['gear.'+k] = T0; x.by['gear.'+k] = DEVICE; }); return x; };
      const side = (base, by, t, facts) => { const x = JSON.parse(JSON.stringify(base)); Object.assign(x.gear, facts);
        Object.keys(facts).forEach(k => { x.at['gear.'+k] = t; x.by['gear.'+k] = by; }); return x; };
      const eff = st => gearEff(st.gear);
      // one dagger already dropped, and stored by this device: the common base
      const b1 = mkBase({ [D+':q']: 2, [D+':e']: true, [D+':lost']: 1 });
      const backVsDrop = eff(mergeState(side(b1, DEVICE, T, { [D+':lost']: 0 }), side(b1, 'otherdevice1', T + 1, { [D+':lost']: 2 }), b1));
      const backVsUneq = eff(mergeState(side(b1, DEVICE, T, { [D+':lost']: 0 }), side(b1, 'otherdevice1', T + 1, { [D+':eq']: false }), b1));
      const bothBack = eff(mergeState(side(b1, DEVICE, T, { [D+':lost']: 0 }), side(b1, 'otherdevice1', T + 1, { [D+':lost']: 0 }), b1));
      // one arrow already dropped and stored by this device, then each device drops one more offline
      const b2 = mkBase({ [A+':q']: 20, [A+':e']: true, [A+':lost']: 1 });
      const bothDrop = mergeState(side(b2, DEVICE, T, { [A+':lost']: 2 }), side(b2, 'otherdevice1', T + 1, { [A+':lost']: 2 }), b2).gear[A+':lost'];
      // nothing dropped yet (base without the fact)
      const b0 = mkBase({}), one = { [D+':q']: 2, [D+':e']: true, [D+':lost']: 1 };
      const firstBoth = mergeState(side(b0, DEVICE, T, one), side(b0, 'otherdevice1', T + 1, one), b0).gear[D+':lost'];
      // our drop landed but we missed the answer and the echo (base still without it); the other device then dropped
      // one more and got it back (1, written by it): still one gone, not two
      const missedEcho = mergeState(side(b0, DEVICE, T, one), side(b0, 'otherdevice1', T + 2, one), b0).gear[D+':lost'];
      const echo = mergeState(side(b0, DEVICE, T, one), side(b0, DEVICE, T, one), b0).gear[D+':lost'];
      const mixed = mergeState(side(b0, DEVICE, T, one), side(b0, 'otherdevice1', T + 1, { '900100003:q': 1, '900100003:e': true, '900100003:eq': false }), b0).gear;
      return { backVsDrop, backVsUneq, bothBack, bothDrop, firstBoth, missedEcho, echo, mixed }; });
    check('Get it back here, another dagger dropped on the other device: one gone', JSON.stringify(m2.backVsDrop) === JSON.stringify({ '900100004': { q: 2, e: true, lost: 1 } }), m2);
    check('Get it back here, unequipped on the other device: nothing gone, unequipped', JSON.stringify(m2.backVsUneq) === JSON.stringify({ '900100004': { q: 2, e: true, eq: false } }), m2);
    check('both devices Get it back: nothing gone', JSON.stringify(m2.bothBack) === '{}', m2);
    check('one arrow dropped and stored, then one more on each device: three gone', m2.bothDrop === 3, m2);
    check('the very first drop on both devices from an untouched item counts once (the safe side)', m2.firstBoth === 1, m2);
    check('our drop landed but its echo was missed, the other device dropped and got one back: one gone, not two', m2.missedEcho === 1, m2);
    check('…and this device\'s own drop coming back from the db counts once', m2.echo === 1, m2);
    check('a drop here and an unequip on the other device: both kept', m2.mixed['900100004:lost'] === 1 && m2.mixed['900100003:eq'] === false, m2);
    // L1: an entry D&D Beyond lists with none: no buttons; unequipping it (from code) doesn't make it vanish
    check('an entry with none (Javelin ×0): no gear buttons', !(await q.$('[data-k="900100031"]')));
    await q.evaluate(() => gearEq('900100031')); await q.waitForTimeout(200);
    check('…and unequipped here it stays in the inventory', await q.evaluate(() => DATA.inventory.some(i => i.id === 900100031) && !D.weapons.find(w => w.name === 'Javelin').equipped));
    await q.evaluate(() => gearEq('900100031'));
    // L3: two D&D Beyond entries called Dagger: the change list says which
    await tap(q, 'geardrop', DAGGER);
    check('two Dagger entries: the change line says which ("Dagger (equipped, ×2) 2 → 1")', (await look(q)).ch.includes('Dagger (equipped, ×2) 2 → 1'), (await look(q)).ch);
    await q.evaluate(() => gearBack('900100004')); await q.waitForTimeout(250);
    // L2: eating the last ration disables its Drop at once (no repaint)
    await q.evaluate(() => { for (let k = 0; k < 4; k++) useItem('Rations'); });
    check('rations all eaten: their Drop is disabled straight away', await q.evaluate(() => document.querySelector('[data-act="geardrop"][data-k="900100011"]').disabled));
    await q.evaluate(() => { S.spent = {}; save(); render(); });
    // L5: a wand dropped when the page loads, got back, then Clear: its charges are in the snapshot and on the list after
    await tap(q, 'geardrop', WAND); await q.reload(); await q.waitForTimeout(900); await gearTab(q);
    await q.evaluate(() => gearBack('900100022')); await q.waitForTimeout(250);
    const l5 = await q.evaluate(() => { S.base = snapshotBase(); S.baseAt = Date.now(); save(); const had = 'i_wand-of-magic-missiles' in S.base;
      S['i_wand-of-magic-missiles'] += 1; save(); return { had, line: changes().some(c => /Wand of Magic Missiles/.test(c.t)) }; });
    check('wand dropped at load, got back, Clear: its counter is in the snapshot, and a charge used shows on the list', l5.had && l5.line, l5);
    // nits: no "dropped" note when nothing was dropped; the fold's title isn't a heading inside the button
    await q.evaluate(() => { document.querySelectorAll('.toast.geartoast').forEach(t => t.remove()); gearBack('900100004'); });
    check('Get it back with nothing to get back: no note', await q.evaluate(() => !document.querySelector('.toast.geartoast')));
    await tap(q, 'geardrop', ROPE);
    check('the Lost or left behind summary holds no heading element', await q.evaluate(() => !document.querySelector('.lostcard summary h1,.lostcard summary h2,.lostcard summary h3') && !!document.querySelector('.lostcard summary .lostt')));
    check('the tracker-only note shows only under the card whose item changed', await q.evaluate(() => { gearEq('900100021'); const notes = [...document.querySelectorAll('[data-panel="gear"] section.card .gearnote')].map(n => n.closest('section').querySelector('h2').textContent); gearEq('900100021'); return notes.length === 1 && /Kits/.test(notes[0]); }));
    check('review fixes: no page errors', !q.errs.length, q.errs); await q.close2();
  }

  // ── the layout in every look, light and dark (390 px), and on a wide screen ──
  for (const scheme of ['dark', 'light']) {
    const r = await openSheet(browser, F, 390, scheme); await gearTab(r);
    const bad = [];
    for (const lk of LOOKS) { await setLook(r, lk);
      const l = await layout(r), sw = await r.evaluate(() => document.documentElement.scrollWidth), off = l.filter(x => !tidy(x));
      if (sw > 390 || l.length < 10 || off.length) bad.push({ lk, sw, off }); }
    check('390 px ' + scheme + ', all ' + LOOKS.length + ' looks: the buttons on the right edge (Drop first, Equip last), Attune under the name, 44 px tall, no sideways scroll', LOOKS.length === 8 && !bad.length, bad);
    for (const lk of ['pirate', 'space']) { await setLook(r, lk);
      await r.evaluate(() => { const s = [...document.querySelectorAll('[data-panel="gear"] section.card')].find(c => /Weapons/.test(c.querySelector('h2').textContent)); s.scrollIntoView({ block: 'start' }); window.scrollBy(0, -150); });
      await r.waitForTimeout(150); await shot(r, 'gear-rows-390-' + scheme + '-' + lk); }
    await setLook(r, 'pirate');
    if (scheme === 'light') { await viaMenu(r, '[data-act="geareq"][data-k="'+SWORD+'"]'); await r.waitForTimeout(300); await shot(r, 'gear-undo-stow-390-light'); await r.click('.toast.geartoast .gundo'); }
    check('looks ' + scheme + ': no page errors', !r.errs.length, r.errs); await r.close2();
  }
  {
    const r = await openSheet(browser, F, 1100, 'dark'); await gearTab(r);
    const l = await layout(r), sw = l.find(x => x.name === 'Shortsword');
    // Weapons and Armour are two cards, weapons first (Menno, 2 Dec, H11-5)
    const wa = await r.evaluate(() => { const cs = [...document.querySelectorAll('[data-panel="gear"] section.card')], t = c => c.querySelector('h2').textContent.trim(), at = n => cs.findIndex(c => t(c).endsWith(n));
      const f = c => c ? [...c.querySelectorAll('.iname')].map(n => (DATA.inventory.find(x => x.name === n.textContent.trim()) || {}).filter) : null;
      return { w: at('Weapons'), a: at('Armour'), old: cs.some(c => /Weapons and armour/.test(t(c))), wf: f(cs[at('Weapons')]), af: f(cs[at('Armour')]) }; });
    check('Weapons and Armour are their own cards, weapons first, each holding only its kind', !wa.old && wa.w >= 0 && wa.a > wa.w && wa.wf.length && wa.wf.every(x => x === 'Weapon') && wa.af.length && wa.af.every(x => x === 'Armor'), wa);
    check('wide screen: every row\'s buttons sit beside its name on the right edge, Drop first and Equip / Unequip last, Attune under the name', !!sw && l.length >= 10 && l.every(x => tidy(x) && x.beside), l.filter(x => !tidy(x) || !x.beside));
    check('wide screen: the cloak\'s End attunement is under its name, not in the group', l.some(x => x.name === 'Cloak of Protection' && x.at && !x.at.inGroup && x.at.under), l.find(x => x.name === 'Cloak of Protection'));
    check('wide screen: no sideways scroll, no page errors', await r.evaluate(() => document.documentElement.scrollWidth <= 1100) && !r.errs.length, r.errs);
    await r.evaluate(() => { [...document.querySelectorAll('[data-panel="gear"] section.card')].find(c => /Weapons/.test(c.querySelector('h2').textContent)).scrollIntoView({ block: 'start' }); window.scrollBy(0, -200); });
    await r.waitForTimeout(150); await shot(r, 'gear-rows-1100-dark'); await r.close2();
  }

  // ── H13-1 (Menno, 8 Dec): the buttons on the title's line at every width, a long title cut with "…", the chips
  // under the name, the main action on the right; weapons and armour fold their facts like the other items ──
  for (const [w, theme] of [[320, 'light'], [390, 'dark']]) {
    const r = await openSheet(browser, F, w, theme); await gearTab(r); await r.waitForTimeout(400);
    const rows = await r.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] .item.gr')].filter(x => x.querySelector(':scope > .gearctl')).map(x => {
      const R = e => e.getBoundingClientRect(), t = x.querySelector('.gtl'), c = x.querySelector(':scope > .gearctl'), d = x.querySelector(':scope > details.use'), b = [...c.querySelectorAll('.btn')];
      const chip = x.querySelector('.chipline'), nm = x.querySelector('.iname'), mid = e => (R(e).top + R(e).bottom) / 2;
      return { name: nm && nm.textContent, onTitle: Math.abs(mid(b[0]) - mid(t)) <= 3, cut: nm.scrollWidth > nm.clientWidth + 1, ell: getComputedStyle(nm).textOverflow === 'ellipsis' && R(t).right <= R(x.querySelector(':scope > .n')).right + 1,
        lastRight: Math.abs(R(b[b.length - 1]).right - R(x).right) < 2, chipUnder: !chip || R(chip).top >= R(t).bottom - 2, inRow: R(t).right <= R(c).left + 1,
        grip: (g => !g || !g.offsetParent || Math.abs(mid(g) - mid(t)) <= 1)(x.querySelector('.ghandle')),
        wa: !!x.closest('section.card') && /Weapons|Armour/.test(x.closest('section.card').querySelector('h2').textContent), desc: !!d }; }));
    const bad = rows.filter(x => !x.onTitle || !x.lastRight || !x.chipUnder || !x.inRow || !x.ell || !x.grip);
    check(w + ' px ' + theme + ': every row\'s buttons on its title\'s line, the main action on the right, chips under the name, the title never under the buttons, the drag grip level with the name (H13-5)', rows.length >= 10 && !bad.length, bad);
    check(w + ' px ' + theme + ': weapons and armour fold their text' + (w === 320 ? '; a long title is cut with "…"' : ''), rows.filter(x => x.wa).length >= 3 && rows.filter(x => x.wa).every(x => x.desc) && (w !== 320 || rows.some(x => x.cut)), rows.filter(x => x.wa || x.cut));
    if (w === 320) await shot(r, 'gear-rows-320-light-cut');
    // H13-7 (Menno, 8 Dec): a text that fits its line has no chevron and opens nothing; one that doesn't opens without
    // its text moving; H13-2: the chevron turns back when it shuts. H13-9: the Action resources card's ? (no "saved to
    // your account" line)
    const fold = await r.evaluate(async () => { const all = [...document.querySelectorAll('[data-panel="gear"] details.use')].filter(d => d.offsetParent);
      const fit = all.filter(d => d.classList.contains('fits')), cut = all.find(d => !d.classList.contains('fits'));
      const top = d => { const w = document.createTreeWalker(d.open ? d.querySelector('.foldbd') : d.querySelector('.foldln'), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && !n.textContent.trim()); const g = document.createRange(); g.selectNodeContents(n); return g.getClientRects()[0].top; };
      const f0 = fit[0]; if (f0) f0.querySelector('summary').click();
      const t0 = top(cut); cut.querySelector('summary').click(); await new Promise(f => setTimeout(f, 300)); const t1 = top(cut); cut.querySelector('summary').click(); await new Promise(f => setTimeout(f, 300));
      return { fits: fit.length, fitShut: !f0 || !f0.open, chevHidden: fit.every(d => getComputedStyle(d.querySelector('.chev')).display === 'none'), cutOk: fit.every(d => { const l = d.querySelector('.foldln'); return l.scrollWidth <= l.clientWidth + 1; }),
        jump: Math.round(t1 - t0), back: getComputedStyle(cut.querySelector('.chev')).transform }; });
    check(w + ' px: a description that fits its line has no chevron and stays shut; a long one opens without moving its text, and its chevron turns back', (w === 320 || fold.fits >= 1) && fold.fitShut && fold.chevHidden && fold.cutOk && Math.abs(fold.jump) <= 1 && /^matrix\(0\.70/.test(fold.back), fold);
    await r.evaluate(() => document.querySelector('[data-tab="combat"]').click()); await r.waitForTimeout(250);
    check(w + ' px: Action resources has a ? in its top right instead of "saved to your account"', await r.evaluate(() => { const h = [...document.querySelectorAll('[data-panel="combat"] .cardhead')].find(c => /Action resources/.test(c.textContent));
      const q = h && h.querySelector('.qbtn[data-term="Action resources"]'); return !!q && !/saved to your account|tracked on this device/i.test(h.textContent) && q.getBoundingClientRect().right > h.getBoundingClientRect().right - 2; }));
    await r.evaluate(() => document.querySelector('[data-tab="gear"]').click()); await r.waitForTimeout(250);
    check(w + ' px: no page errors', !r.errs.length, r.errs); await r.close2();
  }

  // ── item tooltips: D&D Beyond's own description, kept by compact() as plain text (v5) ──
  // compact() on an invented D&D Beyond answer: a homebrew item whose description has entities, a list, a table, an
  // escaped tag and more than the per-item cap, ITEM_DESC.max (20,000 characters since 25 Nov, 1,400 before; all text
  // here is made up for this test)
  const LONG = 'The lid turns a quarter and an invented snack rolls out, still warm. '.repeat(300);
  const HTML = '<p>This <strong>invented</strong> box&rsquo;s lid opens with a &ldquo;click&rdquo;.</p><ul><li>Snack one</li><li>Snack two</li></ul>'
    + '<table><tbody><tr><th>d4</th><th>Snack</th></tr><tr><td>1</td><td>Biscuit</td></tr></tbody></table><p>It hums when HP &lt; 10 &amp; shows &lt;b&gt;no tags&lt;/b&gt;.</p><p>' + LONG + '</p>';
  const BOX = { id: 900100050, quantity: 1, equipped: false, isAttuned: false, containerEntityId: 1, limitedUse: null,
    definition: { id: 900200050, name: 'Infernal Puzzle Box of Endless Snackage', type: 'Wondrous item', filterType: 'Wondrous item', rarity: 'Rare', canAttune: true, magic: true, weight: 2, isContainer: true, weightMultiplier: 0, description: HTML, snippet: 'Snacks, forever.' } };
  let box;
  {
    const r = await openSheet(browser, F, 390, 'dark');
    const c = await r.evaluate(x => { const d = compact({ data: { id: 1, name: 'Invented', inventory: [x] } }), i = d.inventory[0];
      // a big inventory: the descriptions share one budget, then each keeps a short one
      const many = compact({ data: { id: 1, inventory: Array.from({ length: 120 }, (_, k) => ({ id: k, quantity: 1, containerEntityId: 1, definition: { id: k, name: 'Trinket ' + k, description: '<p>' + 'Invented words. '.repeat(120) + '</p>' } })) } }).inventory;   // (120 × ~1,900 characters: past the budget)
      // the sync window: the same item with its description cut at another length is no difference (review L1)
      const o2 = JSON.parse(JSON.stringify(d)), n2 = JSON.parse(JSON.stringify(d)); n2.inventory[0].desc = cutText(i.desc, 300);
      // a description that just ends in " …" (not cut by compact): no "rest is on D&D Beyond" line (review L2)
      const own = itemTip(Object.assign({}, i, { desc: 'An invented short text that trails off …' }))[1];
      return { cap: ITEM_DESC, v: d.v, i, total: many.reduce((a, j) => a + j.desc.length, 0), last: many[119].desc.length, dupText: many[0].text, rows: syncRows(o2, n2).map(x => x.k + ":" + x.d), own }; }, BOX);
    box = c.i;
    check('compact(): the item keeps its description as plain text (v5): entities, list and table kept as text', c.v === 5 && /box’s lid opens with a “click”\./.test(box.desc) && /\n• Snack one\n• Snack two/.test(box.desc) && /d4 ¦ Snack/.test(box.desc) && /HP < 10 & shows/.test(box.desc), box.desc.slice(0, 300));
    check('compact(): nothing in it reads as a tag (the server refuses markup in a stored sheet)', !/<\s*[a-zA-Z!/?]/.test(JSON.stringify(c.i)) && !/\\u003c/i.test(JSON.stringify(c.i)), box.desc.slice(0, 300));
    check('compact(): cut at the per-item cap (' + c.cap.max + ' characters), ending in "…"', box.desc.length <= c.cap.max + 2 && box.desc.length > 2000 && /…$/.test(box.desc), box.desc.length);
    check('compact(): a big inventory shares one budget (' + c.cap.total + ' characters), then each item keeps a short text', c.total <= c.cap.total + c.cap.max + 2 + 120 * (c.cap.short + 2) && c.last <= c.cap.short + 2, { total: c.total, last: c.last });
    check('compact(): an item\'s short text is left out when its description starts with it (kept when it doesn\'t)', c.dupText === '' && box.text === 'Snacks, forever.', [c.dupText, box.text]);
    check('sync window: a description cut at another length is no difference', !c.rows.length, c.rows);
    check('tooltip: a text that only ends in " …" gets no "the rest is on D&D Beyond" line', !/The rest of the text/.test(c.own), c.own);
    // the size cap (independent review M1, 4 Nov): a 3-class caster with the Grow tab's next levels, 40 spells a class
    // and 250 items with long descriptions (all invented) stays under the trim target (460 KB; the server takes 524,288 bytes); cut, if ever, in a fixed order
    // n items, spells a class: the size, the Grow next levels, what was cut, and whether reversing the inventory
    // changes any item's text (it mustn't: the budget and the cut go by D&D Beyond id and length, never list order)
    const sizeCase = (n, spells) => r.evaluate(([n, spells]) => {
      const words = k => '<p>' + 'Invented words for the size test, with a little more to say. '.repeat(k) + '</p>';
      const cls = (name, k) => ({ id: k, level: 1, isStartingClass: k === 1, definition: { name, hitDice: 8, spellCastingAbilityId: 6, sources: [{ sourceId: 145 }],
          classFeatures: Array.from({ length: 20 }, (_, l) => ({ id: k * 100 + l, name: name + ' Feature ' + l, requiredLevel: l + 1, description: words(20) })) },
        classFeatures: Array.from({ length: 20 }, (_, l) => ({ definition: { id: k * 100 + l, name: name + ' Feature ' + l, requiredLevel: l + 1, description: words(20) } })) });
      const raw = { data: { id: 1, name: 'Invented Giant', classes: [cls('Sorcerer', 1), cls('Warlock', 2), cls('Bard', 3)],
        classSpells: [1, 2, 3].map(k => ({ characterClassId: k, spells: Array.from({ length: spells }, (_, s) => ({ prepared: true, definition: { name: 'Invented Spell ' + k + '-' + s, level: 1 + s % 5, description: words(30) } })) })),
        inventory: Array.from({ length: n }, (_, k) => ({ id: 5000 + k, quantity: 1, containerEntityId: 1, definition: { id: 6000 + k, name: 'Invented Item ' + k, filterType: 'Wondrous item', description: words(10 + k % 40), snippet: 'Invented Item ' + k + ' snippet.' } })) } };
      const size = d => new TextEncoder().encode(JSON.stringify(d)).length;
      const a = compact(raw), rev = JSON.parse(JSON.stringify(raw)); rev.data.inventory.reverse();
      const b = compact(rev), byId = d => JSON.stringify(d.inventory.map(i => [i.id, i.desc, i.text]).sort((x, y) => x[0] - y[0]));
      return { kb: Math.round(size(a) / 1000), next: a.classes.map(k => k.next.length), short: a.inventory.filter(i => i.desc.length <= 302).length, empty: a.inventory.filter(i => !i.desc).length,
        same: byId(a) === byId(b) }; }, [n, spells]);
    const z = await sizeCase(250, 40);
    check('size: a 3-class caster (next levels, 120 spells) with 250 long item texts is ' + z.kb + ' KB: under the 460 KB trim target, nothing emptied (the server takes 512 KB)', z.kb <= 460 && !z.empty && z.next.every(n => n > 0), z);
    check('size: which texts the description budget cuts doesn\'t depend on the inventory\'s order', z.same, z);
    const zz = await sizeCase(600, 40);
    check('size cap: a freak sheet (600 items, 120 spells) is cut to ' + zz.kb + ' KB, under the 460 KB target; item texts go first', zz.kb <= 460 && zz.short > 0, zz);
    check('size cap: the cut doesn\'t depend on the inventory\'s order', zz.same, zz);
    await r.close2();
  }
  // the sheet: the variant at v5, every item with an invented description, plus the homebrew box from compact()
  const F3 = fixtureSheet('rogue-fighter', d3 => { variant(d3); d3.v = 5; d3.inventory.forEach(i => { i.desc = 'Invented test text for the ' + i.name + '.'; }); d3.inventory.push(Object.assign({}, box, { inPack: false, cont: undefined })); }, 'gear-tips');
  for (const scheme of ['dark', 'light']) {
    const t = await openSheet(browser, F3, 390, scheme); await gearTab(t);
    const BOXN = 'Infernal Puzzle Box of Endless Snackage';
    const tip = async term => { await t.evaluate(n => { closeTip('now'); const b = [...document.querySelectorAll('.iname.term')].find(x => x.dataset.term === n); b.scrollIntoView({ block: 'center' }); }, term);
      await t.click('[data-panel="gear"] .iname.term[data-term="' + term + '"]'); await t.waitForTimeout(300);
      return t.evaluate(() => { const b = document.querySelector('#bubble'); return b ? { k: b.querySelector('.bk').textContent, title: b.querySelector('.bt').textContent, x: b.querySelector('.bx').innerText, html: b.querySelector('.bx').innerHTML, foot: (b.querySelector('.bfoot') || {}).textContent || '' } : null; }); };
    const hb = await tip(BOXN);
    if (scheme === 'dark') {
      check('every item\'s name is a tappable term on the Gear tab', await t.evaluate(() => [...document.querySelectorAll('[data-panel="gear"] .item.gr .iname')].every(b => b.matches('button.term[data-term]'))));
      check('homebrew item: tap its name → its kind, rarity and attunement, then its facts and D&D Beyond\'s text', !!hb && hb.k === 'Wondrous item, Rare, Needs attunement' && hb.title === BOXN
        && /^0\.9 kg/.test(hb.x) && /box’s lid opens with a “click”\./.test(hb.x) && /<li>Snack one<\/li>/.test(hb.html) && /The rest of the text is on D&D Beyond\./.test(hb.x), hb);
      check('…shown as text, not markup (the escaped tag stays text)', !!hb && !/<b>no tags/.test(hb.html) && /no tags/.test(hb.x), hb && hb.html.slice(0, 400));
    }
    await shot(t, 'gear-tooltip-390-' + scheme);
    if (scheme === 'light') { check('light: no page errors', !t.errs.length, t.errs); await t.close2(); continue; }
    const dg = await tip('Dagger');
    check('a weapon: damage, range in metres, properties, weight in kg, then its text; the footer says how many you have',
      !!dg && dg.k === 'Simple weapon' && /^1d4 piercing, 6\/18 m, Finesse, Light, Thrown, Nick, 0\.5 kg/.test(dg.x) && /Invented test text for the Dagger\./.test(dg.x) && /×2/.test(dg.foot), dg);
    const sh = await tip('Shield');
    check('a shield: +2 AC', !!sh && sh.k === 'Shield' && /^\+2 AC/.test(sh.x), sh);
    const wd = await tip('Wand of Magic Missiles');
    check('an item with charges: its own text, with its charges counter in the footer', !!wd && /Invented test text for the Wand/.test(wd.x) && /Uncommon/.test(wd.k) && !!(await t.$('#bubble .bfoot')), wd);
    // keyboard: Enter on a name opens it, focus goes into the bubble, Escape closes it and focus comes back
    await t.evaluate(() => closeTip('now'));
    await t.focus('[data-panel="gear"] .iname.term[data-term="Shortsword"]'); await t.keyboard.press('Enter'); await t.waitForTimeout(300);
    const kb = await t.evaluate(() => ({ open: !!document.querySelector('#bubble'), inside: !!document.querySelector('#bubble') && document.querySelector('#bubble').contains(document.activeElement), title: (document.querySelector('#bubble .bt') || {}).textContent }));
    await t.keyboard.press('Escape'); await t.waitForTimeout(250);
    check('keyboard: Enter on an item\'s name opens its bubble with focus inside; Escape closes it and focus is back on the name',
      kb.open && kb.inside && kb.title === 'Shortsword' && await t.evaluate(() => !document.querySelector('#bubble') && document.activeElement && document.activeElement.dataset.term === 'Shortsword'), kb);
    check('item names never turn into links in other texts', await t.evaluate(n => !GKEYS.includes(n) && !GKEYS.includes('Dagger') && !GKEYS.includes('Rope'), BOXN));
    // a dropped item: its name in Lost or left behind opens the same bubble
    await t.evaluate(() => { gearDrop('900100021'); document.querySelector('.lostcard').open = true; }); await t.waitForTimeout(250);
    await t.evaluate(() => document.querySelector('.lostcard .iname').scrollIntoView({ block: 'center' })); await t.click('.lostcard .iname.term'); await t.waitForTimeout(300);
    check('Lost or left behind: the dropped cloak\'s name opens its bubble', await t.evaluate(() => /Invented test text for the Cloak of Protection/.test((document.querySelector('#bubble .bx') || {}).textContent || '')));
    await t.evaluate(() => { closeTip('now'); gearBack('900100021'); });
    // an item added here (➕ Add item): its SRD text from the item list (invented here)
    // (as ➕ Add item stores it, §11 addSet: the description stays in S.addm, the mirror S.added leaves it out)
    await t.evaluate(() => { const inv = invFrom({ n: 'Grappling Hook', k: 'gear', w: 4, d: 'An invented hook text for this test.' }, null, 1, false); addSet({ [inv.id]: { inv, had: 0, at: Date.now() } }); save(); addedChanged(); });
    const ad = await tip('Grappling Hook');
    check('an item added here: its tooltip shows its text from the item list', !!ad && /^1\.8 kg/.test(ad.x) && /An invented hook text for this test\./.test(ad.x) && !/Sync with D&D Beyond/.test(ad.x), ad);
    check('tooltips: no page errors', !t.errs.length, t.errs); await t.close2();
  }
  // a sheet saved before v5 (no descriptions yet): the facts it has, and a note that a sync brings the text
  {
    const o = await openSheet(browser, fixtureSheet('rogue-fighter', d => { d.v = 4; }, 'gear-tips-old'), 390, 'dark'); await gearTab(o);
    await o.evaluate(() => document.querySelector('[data-panel="gear"] .iname.term[data-term="Dagger"]').scrollIntoView({ block: 'center' })); await o.click('[data-panel="gear"] .iname.term[data-term="Dagger"]'); await o.waitForTimeout(300);
    const x = await o.evaluate(() => ({ old: DATA_OLD, t: (document.querySelector('#bubble .bx') || {}).innerText || '' }));
    check('an older saved sheet: the bubble shows the facts and "sync to read its description", no description yet', x.old && /^1d4 piercing, 6\/18 m/.test(x.t) && /Sync with D&D Beyond to read this item’s own description here\./.test(x.t) && !/Proficiency with a Dagger/.test(x.t), x);
    check('older sheet: no page errors', !o.errs.length, o.errs); await o.close2();
    // a term the sheet already explains keeps its entry: the try-out mage's Thieves' Tools (its tool proficiency)
    const m = await openSheet(browser, 'trial-mage.html', 390, 'dark'); await gearTab(m);
    check('an item the sheet already explains keeps that entry (try-out mage: Thieves\' Tools, the tool proficiency), still tappable', await m.evaluate(() => /^Tool/.test(G["Thieves' Tools"][0]) && !ITEM_TIPS.has("Thieves' Tools") && !!document.querySelector('[data-panel="gear"] .iname.term[data-term="Thieves\' Tools"]')));
    await m.close2();
  }
  // an item named like a spell: an invented "Shield" (the variant's) and "Light" (a lamp) next to the Shield spell and
  // the Light cantrip (invented texts). The Gear tab and Lost or left behind open the item's own bubble; the Spells tab
  // (and prose, through G) keeps the spell's
  {
    const spell = (name, level, text) => ({ name, level, school: level ? 'Abjuration' : 'Evocation', from: 'Wizard', ab: null, prepared: true, always: false, slot: !!level, lu: null, ritual: false, conc: false,
      castTime: level ? '1 reaction' : '1 action', range: 0, origin: 'Self', aoe: null, duration: level ? '1 Round' : '1 Hour', save: null, attack: null, scale: null, dmg: [], heal: null, extra: [], higher: false, text });
    const FS = fixtureSheet('rogue-fighter', d => { variant(d); d.v = 5; d.inventory.forEach(i => { i.desc = 'Invented test text for the ' + i.name + ' item.'; });
      d.inventory.push(Object.assign({}, d.inventory.find(i => i.name === 'Shield'), { id: 900100030, defId: 900200030, name: 'Light', type: 'Adventuring gear', filter: 'Other Gear', ac: null, armorType: null, equipped: false, weight: 1, desc: 'Invented test text for a lamp called Light.' }));
      d.spells = (d.spells || []).concat([spell('Shield', 1, 'Invented test text for the Shield spell.'), spell('Light', 0, 'Invented test text for the Light cantrip.')]); }, 'gear-spellname');
    for (const scheme of ['dark', 'light']) {
      const t = await openSheet(browser, FS, 390, scheme); await gearTab(t);
      const open = async sel => { await t.evaluate(() => closeTip('now')); await t.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), sel); await t.click(sel); await t.waitForTimeout(300);
        return t.evaluate(() => { const b = document.querySelector('#bubble'); return b ? { k: b.querySelector('.bk').textContent, title: b.querySelector('.bt').textContent, x: b.querySelector('.bx').innerText } : null; }); };
      const g = await open('[data-panel="gear"] .item.gr .iname.term[data-term="Shield"]');
      check(scheme + ': an item named like a spell: the Gear tab\'s Shield opens the item (Shield · +2 AC, its own text), not the spell',
        !!g && g.k === 'Shield' && g.title === 'Shield' && /^\+2 AC/.test(g.x) && /Invented test text for the Shield item\./.test(g.x) && !/Shield spell/.test(g.x), g);
      await t.screenshot({ path: path.join(SHOTS, 'gear-shield-item-tip-390-' + scheme + '.png') });
      if (scheme === 'light') { check('light (spell names): no page errors', !t.errs.length, t.errs); await t.close2(); continue; }
      const l = await open('[data-panel="gear"] .item.gr .iname.term[data-term="Light"]');
      check('…and the Gear tab\'s Light opens the lamp, not the Light cantrip', !!l && /lamp called Light/.test(l.x) && !/cantrip/.test(l.k + l.x), l);
      check('…the glossary still explains Shield and Light as the spells (for prose and the Spells tab)', await t.evaluate(() => /1st-level Abjuration/.test(G.Shield[0]) && /cantrip/.test(G.Light[0]) && ITEM_G.has('Shield') && ITEM_G.has('Light')));
      await t.evaluate(() => { closeTip('now'); document.querySelector('[data-tab="spells"]').click(); }); await t.waitForTimeout(400);
      const s = await open('[data-panel="spells"] .spn .term[data-term="Shield"]');
      check('…the Spells tab\'s Shield opens the spell\'s bubble', !!s && /1st-level Abjuration/.test(s.k) && /Invented test text for the Shield spell\./.test(s.x), s);
      await t.evaluate(() => { closeTip('now'); document.querySelector('[data-tab="gear"]').click(); }); await t.waitForTimeout(300);
      await t.evaluate(() => { gearDrop('900100020'); document.querySelector('.lostcard').open = true; }); await t.waitForTimeout(250);
      const lost = await open('.lostcard .iname.term[data-term="Shield"]');
      check('…a dropped Shield in Lost or left behind opens the item too', !!lost && lost.k === 'Shield' && /Invented test text for the Shield item\./.test(lost.x), lost);
      check('spell names: no page errors', !t.errs.length, t.errs); await t.close2();
    }
  }

  // ── a shared, read-only sheet (VIEW): shows the owner's drops, offers no buttons ──
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, colorScheme: 'dark' });
    await ctx.addInitScript(() => { window.SHEET = { mine: false, character: { id: 'viewtest' } }; });
    const v = await ctx.newPage(); v.errs = []; v.on('pageerror', e2 => v.errs.push(e2.message));
    await v.goto(url(F)); await v.waitForTimeout(900);
    await v.evaluate(() => { document.querySelector('[data-tab="gear"]').click(); const r = JSON.parse(JSON.stringify(S)); r.gear = { '900100001:q': 1, '900100001:e': true, '900100001:lost': 1, '900100003:q': 1, '900100003:e': true, '900100003:eq': false }; takeRemote(r); });
    await v.waitForTimeout(300);
    const r = await v.evaluate(() => ({ view: VIEW, lost: [...document.querySelectorAll('.lostcard .iname')].map(x => x.textContent), buttons: document.querySelectorAll('[data-act="geardrop"],[data-act="geareq"],[data-act="gearback"]').length,
      sword: D.weapons.find(w => w.name === 'Shortsword').equipped }));
    check('shared sheet: the owner\'s drop and unequip show, with no buttons', r.view && r.lost.includes('Leather') && !r.buttons && r.sword === false, r);
    await v.evaluate(() => document.querySelector('[data-panel="gear"] .iname.term[data-term="Shortsword"]').scrollIntoView({ block: 'center' }));
    await v.click('[data-panel="gear"] .iname.term[data-term="Shortsword"]'); await v.waitForTimeout(300);
    check('shared sheet: an item\'s name still opens its tooltip; a sheet without descriptions yet shows its facts, never "sync" (only the owner can)',
      await v.evaluate(() => (document.querySelector('#bubble .bt') || {}).textContent === 'Shortsword' && /^1d6 piercing/.test(document.querySelector('#bubble .bx').innerText) && !/Sync/.test(document.querySelector('#bubble .bx').innerText)));
    check('shared sheet: no page errors', !v.errs.length, v.errs); await ctx.close();
  }
});
