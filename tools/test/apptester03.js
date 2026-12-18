// The AppTester-03 check of 8 Nov 2026 (a 2024 Dragonborn Sage, Sorcerer 5 / Bard 5 / Cleric 3), on an invented
// character of the same shape: tools/test/fixtures/raw/sage-trio.json (Odessa Brightscale), a raw D&D Beyond answer
// the engine compacts itself (DATA_RAW, §2), so compact() is tested too. Never the real player's sheet.
// What it pins:
//   custom items (customItems): in the inventory with name, quantity, weight, cost and their own description (plain
//     text), a tooltip on the Gear tab, one kept inside a container;
//   custom actions (customActions): roll buttons on the Combat tab (a save one with its dice and damage type, an
//     attack one with its to-hit, one with nothing to roll), and Breath Weapon (DC, dice, uses spent on a roll);
//   disguised feats (__DISGUISE_FEAT): hidden while empty, shown with what's granted, still in DATA.feats;
//   containers on the Gear tab: a fold-out with what's inside and "Inside: … of … kg", open to begin with (shut by the
//     player, it stays shut through a repaint), the warnings near 90 % and over 100 % (a Bag of Holding's own warning);
//   the analysis fixes: per-class hit points (Draconic Resilience), Jack of All Trades (2024 skills only, 2014 every
//     check), Thaumaturge's WIS on Arcana and Religion, Darkvision in Senses, a feature listed twice shown once, hidden
//     copies left out, picked options (Divine Order → Thaumaturge), curly quotes decoded, Disciple of Life on a healing
//     spell cast with a slot, a companion's fixed damage, stored data plain text and in size, older saved data.
//   always-prepared domain spells (dtAlwaysPrepared, added by the web app, web/sheet-boot.js withExtras): Aid, Bless and
//     Lesser Restoration join the Cleric as always prepared with the Cleric's DC, no doubles, odd shapes ignored.
// Run: node tools/test/apptester03.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
// Screenshots (390 px): $OUT/at03-*.png.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, OUT, DIST } = require('./lib');
const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'raw', 'sage-trio.json'), 'utf8'));
// A copy of the built trial-brute.html with this raw answer (edited by edit(data), optionally) as its data
function rawSheet(name, edit){
  const raw = JSON.parse(JSON.stringify(RAW)); if (edit) edit(raw.data);
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), re = /(<script id="trial-brute-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  const f = path.join(OUT, 'fixture-' + name + '.html');
  fs.writeFileSync(f, src.replace(re, (m, a, b) => a + JSON.stringify(raw).replace(/<\//g, '<\\/') + b).replace(/<title>[^<]*<\/title>/, '<title>' + raw.data.name + '</title>'));
  return f;
}
// open tab k at once (showTab: no slide, so a quick second switch isn't dropped while the first one slides)
const tab = (p, k) => p.evaluate(k => { closeTip(); showTab(k); }, k).then(() => p.waitForTimeout(250));
const txt = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);

withBrowser(async browser => {
  const p = await openSheet(browser, rawSheet('sage-trio'), 390, 'dark');
  // ── stored data (compact) ──
  const c = await p.evaluate(() => ({ inv: DATA.inventory.filter(i => i.custom), feats: DATA.feats.map(f => [f.name, !!f.hide, (f.opts || []).map(o => o.n)]),
    ca: DATA.customActions, json: JSON.stringify(DATA), bytes: new TextEncoder().encode(JSON.stringify(DATA)).length, fit: DATA_FIT,
    feat: DATA.classes.map(k => [k.name, k.features.map(f => f.name)]), div: (DATA.classes[2].features.find(f => f.name === 'Divine Order') || {}).opts,
    meta: (DATA.classes[0].features.find(f => f.name === 'Metamagic') || {}).text, cap: DATA.inventory.filter(i => i.isContainer).map(i => [i.name, i.cap]) }));
  const shell = c.inv.find(i => i.name === 'Lucky Sea Shell'), map = c.inv.find(i => i.name === 'Folded Reef Map');
  check('custom item: in the inventory with quantity, weight and cost', !!shell && shell.qty === 2 && shell.weight === 1 && shell.cost === 3 && /^custom-/.test(shell.id), shell);
  check('custom item: its description and notes as plain text (bold kept as **x**, the notes under their own heading, H4-13)', !!shell && shell.desc === 'Hums when **storms** are near.\n## Notes\nFrom the old harbour master.', shell && shell.desc);
  check('custom item: one kept inside a container stays there', !!map && map.cont === 880002 && map.inPack === true, map);
  check('custom actions: kept as plain numbers and text', c.ca.length === 3 && c.ca[0].dice === '1d8' && c.ca[0].type === 'Force' && c.ca[0].save === 6 && !c.ca[0].atk
    && c.ca[1].atk && c.ca[1].stat === 2 && c.ca[1].prof && c.ca[0].text === 'A sweep of the tail at everyone close by.', c.ca);
  check('stored data: no markup anywhere (the server refuses it) and within the size cap', !/<\s*[a-zA-Z!/?]/.test(c.json) && c.bytes < c.fit, c.bytes);
  check('disguised feats: the empty ones are flagged, the granted one is not', JSON.stringify(c.feats.filter(f => /Boon|Bargain|Renown/.test(f[0])))
    === JSON.stringify([["Hero's Journey Boon", true, []], ['Dark Bargain', true, []], ['Faction Renown', false, ['Harbour Guild: Trusted']]]), c.feats);
  check('class features: hidden copies left out, one listed twice shown once', c.feat[0][1].filter(n => n === 'Innate Sorcery').length === 1 && c.feat[1][1].filter(n => n === 'Bardic Inspiration').length === 1, c.feat);
  check('class features: the picked option is kept with its feature', JSON.stringify((c.div || []).map(o => o.n)) === '["Thaumaturge"]', c.div);
  check('feature text: curly quotes are characters, not codes', /“Metamagic Options”/.test(c.meta || '') && !/&ldquo;/.test(c.meta || ''), c.meta);
  check('containers keep their capacity', JSON.stringify(c.cap) === JSON.stringify([['Bag of Holding', 500], ['Backpack', 30]]), c.cap);

  // ── numbers (derive) ──
  const d = await p.evaluate(() => ({ hp: [D.hpMax, D.hpCur], ac: D.ac, init: D.initiative, sk: Object.fromEntries(D.skills.map(s => [s.name, s.bonus])), chk: D.checkBonus,
    senses: D.senses, pass: D.passive, fa: D.featActs.map(x => [x.name, x.dice, x.dmgMod, x.type, x.hit, x.save && x.save.ab, x.save && x.save.dc]),
    real: D.realFeats.map(f => f.name), feats: D.feats, life: D.discipleLife }));
  check('HP: 62 + CON × 13 + Draconic Resilience per Sorcerer level (5), 46 taken', JSON.stringify(d.hp) === '[106,60]', d.hp);
  check('AC: Draconic Resilience 10 + DEX + CHA', d.ac === 15, d.ac);
  check('skills: Jack of All Trades +2 on untrained skills, Thaumaturge WIS on Arcana and Religion', d.sk.Athletics === 1 && d.sk.Intimidation === 6 && d.sk.Arcana === 12 && d.sk.Religion === 7
    && d.sk.Persuasion === 14 && d.sk.History === 5 && d.sk.Perception === 4, d.sk);
  check('2024 Jack of All Trades: not on initiative or plain ability checks', d.init === 1 && d.chk.str === -1 && d.pass.perception === 14, [d.init, d.chk, d.pass]);
  check('senses: Darkvision 18 m', JSON.stringify(d.senses) === '[{"name":"Darkvision","m":18}]', d.senses);
  check('Disciple of Life: D&D Beyond\'s bonus is read', d.life === 2, d.life);
  check('feature actions: Breath Weapon (DC 16 DEX, 3d10 fire) and the three custom actions', JSON.stringify(d.fa) === JSON.stringify([
    ['Breath Weapon (Fire)', '3d10', 0, 'Fire', null, 'dex', 16], ['Tail Swipe', '1d8', 0, 'Force', null, 'cha', null], ['Ink Dart', '2d4', 2, 'Poison', 6, null, null], ['Sea Shanty', null, 0, null, null, null, null]]), d.fa);
  check('disguised feats: still in the feat list for code that asks', d.feats.includes("Hero's Journey Boon") && !d.real.includes("Hero's Journey Boon") && !d.real.includes('Dark Bargain') && d.real.includes('Faction Renown'), d.real);

  // ── feet → metres in D&D Beyond's texts, "ft." included (Bardic Inspiration's card said "within 60 ft.") ──
  const ft = await p.evaluate(() => ({ bi: (RES.find(r => r.name === 'Bardic Inspiration') || {}).desc || '',
    t: [ftText('within 60 ft. who can hear'), ftText('a 15-ft. Cone'), ftText('up to 30 ft. Then it ends'), ftText('range 120 ft.'), ftText('60 feet away'), ftText('a 10-foot-radius sphere')] }));
  check('feet → metres: "60 ft." in a tracker\'s text reads 18 m', /within 18 m who can hear you/.test(ft.bi) && !/ft\b/.test(ft.bi), ft.bi);
  check('feet → metres: the abbreviation, its dot kept only at a sentence end', JSON.stringify(ft.t) === JSON.stringify(['within 18 m who can hear', 'a 4.5 m Cone', 'up to 9 m. Then it ends', 'range 36 m.', '18 m away', 'a 3 m radius sphere']), ft.t);

  // ── Stats tab ──
  await tab(p, 'stats');
  const st = await p.evaluate(() => document.querySelector('[data-panel="stats"]').textContent.replace(/\s+/g, ' '));
  check('Stats: Darkvision 18 m under Senses', /Darkvision\s*18 m/.test(st), st.slice(0, 400));
  check('Stats: the Jack of All Trades line under the skills', /Jack of All Trades: \+2 on every skill without a dot/.test(st), st.match(/Jack[^.]*\./));

  // ── Combat tab: other actions ──
  await tab(p, 'combat');
  const cards = await p.evaluate(() => [...document.querySelectorAll('.featact')].map(x => ({ k: x.dataset.feat, t: x.textContent.replace(/\s+/g, ' ').trim(), btn: (x.querySelector('[data-act="featroll"]') || {}).textContent || null })));
  const card = k => cards.find(x => x.k === k) || { t: '' };
  check('Combat: the custom save action has a 🎲 Roll with 1d8 force and its save', /^(🎲)?\s*Roll$/.test(card('c-77001').btn) && /CHA save/.test(card('c-77001').t) && /1d8/.test(card('c-77001').t) && /force/.test(card('c-77001').t) && /custom/.test(card('c-77001').t), card('c-77001'));
  check('Combat: the custom attack has 🎲 Attack, +6 to hit, 2d4+2 poison and its range', /Attack/.test(card('c-77002').btn || '') && /d20\s*\+6/.test(card('c-77002').t) && /2d4\s*\+2/.test(card('c-77002').t) && /poison/.test(card('c-77002').t) && /9 m/.test(card('c-77002').t), card('c-77002'));
  check('Combat: a custom action with nothing to roll is just its text', card('c-77003').btn === null && /Everyone nearby hums along/.test(card('c-77003').t), card('c-77003'));
  check('Combat: Breath Weapon shows DC 16 DEX, 3d10 fire, uses left and metric text', /DC 16 DEX/.test(card('a-breath-weapon-fire').t) && /3d10/.test(card('a-breath-weapon-fire').t)
    && /4 of 5 left/.test(card('a-breath-weapon-fire').t) && /4\.5 m Cone/.test(card('a-breath-weapon-fire').t) && /3d10 Fire/.test(card('a-breath-weapon-fire').t), card('a-breath-weapon-fire'));
  // rolling: the save action's card, then Breath Weapon spends a use
  await p.evaluate(() => document.querySelector('[data-act="featroll"][data-k="c-77001"]').click()); await p.waitForTimeout(2500);
  const roll1 = await txt(p, '#dock .roll');
  check('roll: the custom action rolls 1d8 force, CHA save', /Tail Swipe/.test(roll1 || '') && /1d8/.test(roll1 || '') && /force/i.test(roll1 || '') && /CHA/.test(roll1 || ''), roll1);
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('[data-act="featroll"][data-k="a-breath-weapon-fire"]').click()); await p.waitForTimeout(2500);
  const roll2 = await txt(p, '#dock .roll'), left = await txt(p, '.featact[data-feat="a-breath-weapon-fire"] .featleft');
  check('roll: Breath Weapon shows its DC and spends one use', /DC 16/.test(roll2 || '') && /3d10/.test(roll2 || '') && left === '3 of 5 left', [roll2, left]);
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('[data-act="featroll"][data-k="c-77002"]').click()); await p.waitForTimeout(400);
  // (since 8 Nov an attack rolls at once: straight to the hit card, which offers Roll again with advantage)
  await p.waitForFunction(() => cur && cur.t && !cur.veil, null, { timeout: 10000 }).catch(() => {});
  check('roll: the custom attack rolls to hit', /Ink Dart/.test(await txt(p, '#dock .roll') || '') && await p.evaluate(() => !!(cur && cur.w.name === 'Ink Dart' && cur.t)) && !!(await p.$('#dock [data-act="atkagain"]')), await txt(p, '#dock .roll'));
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);
  check('a shared sheet can\'t roll them (read-only)', await p.evaluate(() => !VIEW_OK.has('featroll')));
  const pet = await txt(p, '.petatkb');
  check('companion: a fixed-damage attack shows its damage', /Peck\s*\+3, 1 piercing/.test(pet || ''), pet);
  await p.screenshot({ path: path.join(OUT, 'at03-combat-390.png') });

  // ── Gear tab: containers, custom items ──
  await tab(p, 'gear');
  const g = await p.evaluate(() => ({ head: [...document.querySelectorAll('[data-panel="gear"] h2')].map(h => h.textContent.trim()),
    folds: [...document.querySelectorAll('details.gcont')].map(x => ({ id: x.dataset.cont, sum: x.querySelector('summary').textContent.replace(/\s+/g, ' ').trim(),
      items: [...x.querySelectorAll(':scope > .contitems > .item .iname')].map(n => n.textContent), open: x.open })),
    kits: [...document.querySelectorAll('[data-panel="gear"] .card')].filter(s => /Kits/.test(s.textContent)).map(s => s.textContent.replace(/\s+/g, ' '))[0] || '',
    warn: [...document.querySelectorAll('.contwarn')].map(x => x.textContent), lb: Math.round(carriedLb() * 10) / 10 }));
  const bag = g.folds.find(x => x.id === '880001') || {}, pack = g.folds.find(x => x.id === '880002') || {};
  // (H13-6, Menno 8 Dec: each bag is a card of its own, titled with its name, after Weapons and Armour)
  check('Gear: each top-level container is its own card, titled with its name (Bag of Holding, Backpack), before Kits', ['Bag of Holding', 'Backpack'].every(n => g.head.includes(n)) && g.head.indexOf('Backpack') < g.head.indexOf('Kits, tools and clothes') && g.head.indexOf('Bag of Holding') > g.head.indexOf('Weapons'), g.head);
  check('Gear: the Bag of Holding folds out with its contents and "Inside: 2 of 225 kg"', /Inside: 2 of 225 kg/.test(bag.sum || '') && /2 things/.test(bag.sum || '')
    && JSON.stringify(bag.items) === '["Potion of Healing","Staff of Healing"]', bag);
  check('Gear: every container\'s list is open to begin with (Menno, 8 Nov)', g.folds.length >= 2 && g.folds.every(x => x.open), g.folds.map(x => x.id + ' ' + x.open));
  check('Gear: the backpack folds out with the rope and the custom map', /Inside: 9\.2 of 13\.5 kg/.test(pack.sum || '') && JSON.stringify(pack.items) === '["Rope","Folded Reef Map"]', pack);
  check('Gear: no warning while there\'s room', !g.warn.length, g.warn);
  // (since #800, 10 Dec: the row's Edit and its hidden menu's entries come between the name and the chip in textContent)
  check('Gear: the custom item is listed with its chip (in front of its folded text since 9 Dec)', /Lucky Sea Shell ×2(Edit.*?Drop)?\s*custom/.test(g.kits), g.kits.slice(0, 300));
  check('carrying: the bag\'s contents weigh nothing, the backpack\'s count (coins too)', g.lb === 38.1, g.lb);   // bag 5 (contents × 0), backpack 5 + 20.5, wand 1, staff 4, shells 2, coins 0.6
  await p.evaluate(() => document.querySelector('details.gcont[data-cont="880001"] > summary').click()); await p.waitForTimeout(200);
  check('Gear: a fold-out the player shuts stays shut through a repaint (the others stay open)', await p.evaluate(() => { render(); return !document.querySelector('details.gcont[data-cont="880001"]').open && document.querySelector('details.gcont[data-cont="880002"]').open; }));
  await p.evaluate(() => document.querySelector('details.gcont[data-cont="880001"] > summary').click()); await p.waitForTimeout(200);
  check('Gear: …and opens again, staying open through a repaint', await p.evaluate(() => { render(); return document.querySelector('details.gcont[data-cont="880001"]').open; }));
  await tab(p, 'gear');
  await p.evaluate(() => { closeTip("now"); document.querySelector('[data-panel="gear"] .iname[data-term="Lucky Sea Shell"]').scrollIntoView({ block: "center" }); });
  await p.click('[data-panel="gear"] .iname[data-term="Lucky Sea Shell"]'); await p.waitForTimeout(400);
  const tip = await txt(p, '#bubble');
  check('Gear: the custom item\'s tooltip has its kind, facts and description', /Custom item/.test(tip || '') && /0\.5 kg/.test(tip || '') && /3 gp/.test(tip || '') && /Hums when storms are near\./.test(tip || '') && /harbour master/.test(tip || ''), tip);
  await p.evaluate(() => closeTip()); await p.waitForTimeout(200);
  const att = await txt(p, '[data-panel="gear"] details.gcont[data-cont="880001"] .contitems');
  check('Gear: an item that needs attunement says it isn\'t attuned', /Staff of Healing[^]*not attuned/.test(att || ''), att);

  // ── Traits tab ──
  await tab(p, 'traits');
  const tr = await p.evaluate(() => document.querySelector('[data-panel="traits"]').textContent.replace(/\s+/g, ' '));
  check('Traits: empty disguised feats hidden', !/Hero's Journey Boon|Dark Bargain/.test(tr), tr.match(/Hero's Journey Boon|Dark Bargain/));
  check('Traits: a granted disguised feat shows with what it grants', /Faction Renown\s*Harbour Guild: Trusted/.test(tr) && /Free passage on the guild's ships/.test(tr), tr.match(/Faction Renown.{0,120}/));
  check('Traits: Divine Order says which order', /Divine Orderlevel 1: Thaumaturge/.test(tr) && /Thaumaturge\. An extra cantrip/.test(tr), tr.match(/Divine Order.{0,160}/));
  check('Traits: Bardic Inspiration and Innate Sorcery once each', (tr.match(/Bardic Inspirationlevel/g) || []).length === 1 && (tr.match(/Innate Sorcerylevel/g) || []).length === 1);
  await p.screenshot({ path: path.join(OUT, 'at03-traits-390.png') });

  // ── Disciple of Life: Cure Wounds with a 1st-level slot heals 2 + 1 more ──
  await tab(p, 'spells');
  await p.evaluate(() => castAt('Cure Wounds', 1, 'sl1')); await p.waitForTimeout(2600);
  const cw = await txt(p, '#dock .roll');
  check('Disciple of Life: +3 on Cure Wounds cast with a 1st-level slot', /Disciple of Life\s*\+3/.test(cw || ''), cw);
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);
  await p.evaluate(() => castAt('Cure Wounds', 1, 'ritual')); await p.waitForTimeout(2600);
  check('Disciple of Life: nothing extra without a slot', !/Disciple of Life/.test(await txt(p, '#dock .roll') || ''));
  check('no page errors', !p.errs.length, p.errs);
  await p.close2();

  // ── the warnings: 90 % and over 100 %, and a Bag of Holding's own ──
  const warnOf = async (name, edit) => { const q = await openSheet(browser, rawSheet(name, edit), 390, 'light'); await tab(q, 'gear');
    const w = await q.evaluate(() => [...document.querySelectorAll('.contwarn')].map(x => ({ over: x.classList.contains('over'), t: x.textContent, cls: x.nextElementSibling && x.nextElementSibling.className })));
    return { q, w }; };
  let { q, w } = await warnOf('sage-trio-near', x => { x.inventory.find(i => i.id === 880007).quantity = 5; x.customItems[1].weight = 2; });   // 27 of 30 lb: 90 %
  check('90 %: a soft "nearly full" over the backpack\'s fold-out', w.length === 1 && !w[0].over && /Nearly full: room for 1\.4 kg more\./.test(w[0].t) && /gcont near/.test(w[0].cls), w);
  await q.close2();
  ({ q, w } = await warnOf('sage-trio-over', x => { x.inventory.find(i => i.id === 880007).quantity = 7; }));   // 35.5 of 30 lb
  check('over 100 %: a clear warning, and the bar turns red', w.length === 1 && w[0].over && /Over capacity: there’s more in it than it can hold/.test(w[0].t) && /gcont over/.test(w[0].cls), w);
  await q.close2();
  ({ q, w } = await warnOf('sage-trio-holding', x => { x.inventory.find(i => i.id === 880004).definition.weight = 480; }));   // 480.5 of 500 lb: 96 %
  check('Bag of Holding near full: its own warning', w.length === 1 && !w[0].over && /bag of holding filled past its limit bursts/.test(w[0].t), w);
  await q.close2();
  ({ q, w } = await warnOf('sage-trio-burst', x => { x.inventory.find(i => i.id === 880004).definition.weight = 520; }));
  check('Bag of Holding over full: the rules\' warning in plain words', w.length === 1 && w[0].over && /Astral Plane/.test(w[0].t), w);
  await q.screenshot({ path: path.join(OUT, 'at03-gear-burst-390.png') });
  check('warning sheets: no page errors', !q.errs.length, q.errs);
  await q.close2();

  // ── review of 8 Nov: ranges, decimals and inches in feet; dice cleaned; fitData; containers in a loop; skill bonuses ──
  const rv = await openSheet(browser, rawSheet('sage-trio-review', x => {
    x.inventory.find(i => i.id === 880001).containerEntityId = 880002;   // the bag in the backpack and the backpack in the bag
    x.inventory.find(i => i.id === 880002).containerEntityId = 880001;
    x.actions.race[0].dice.diceString = '3d10<b>';
    x.inventory.push({ id: 880009, containerEntityId: 900000040, quantity: 1, equipped: false, isAttuned: false, limitedUse: null,
      definition: { id: 9009, name: 'Boots of Quiet', type: 'Wondrous item', filterType: 'Wondrous item', magic: true, canAttune: true, isContainer: false, weight: 1, description: '<p>Invented.</p>', grantedModifiers: [] } });
    x.modifiers.item.push({ type: 'bonus', subType: 'stealth', value: 5, fixedValue: 5, componentId: 9009, friendlySubtypeName: 'Stealth' });   // boots not worn: no +5
    x.modifiers.race.push({ type: 'bonus', subType: 'nature', statId: 1, componentId: 40009, friendlySubtypeName: 'Nature' });   // STR −1, no "minimum +1"
  }), 390);
  await tab(rv, 'gear'); await tab(rv, 'combat');
  const r = await rv.evaluate(() => { showTab('gear'); const names = [...document.querySelectorAll('[data-panel="gear"] .card:not(.gearfavs) .iname')].map(n => n.textContent);   // (Favourites and gifts lists custom items a second time, H4-14)
    const big = JSON.parse(JSON.stringify(DATA)); big.customActions = Array.from({ length: 30 }, (_, i) => ({ id: String(i), name: 'A' + i, text: 'Words. '.repeat(85) }));
    big.classes.forEach(k => { for (let i = 0; i < 120; i++) k.features.push({ name: 'F' + i, level: 1, text: 'Long feature text. '.repeat(73), opts: [{ n: 'O', t: 'x'.repeat(300) }] }); });
    const before = new TextEncoder().encode(JSON.stringify(big)).length, after = new TextEncoder().encode(JSON.stringify(fitData(big))).length;
    return { names, before, after, fit: DATA_FIT, dice: D.featActs[0].dice, stealth: D.skills.find(s => s.name === 'Stealth').bonus, nature: D.skills.find(s => s.name === 'Nature').bonus,
      arcana: D.skills.find(s => s.name === 'Arcana').bonus, pet: [...document.querySelectorAll('.pettext')].map(x => x.textContent).join(' | '),
      ft: [ftText('range 80/320 ft.'), ftText('20/60 feet away'), ftText('reach 2.5 ft. Then'), ftText('see a5ft.html'), ftText('5 ft. 10 in. tall'), ftText('a 1,000-foot drop')] }; });
  check('review M1: ranges convert both numbers', r.ft[0] === 'range 24/96 m.' && r.ft[1] === '6/18 m away' && /24\/96 m/.test(r.pet), [r.ft, r.pet]);
  check('review M2: decimals, glued numbers and feet-and-inches', r.ft[2] === 'reach 0.8 m. Then' && r.ft[3] === 'see a5ft.html' && r.ft[4] === '1.8 m tall' && r.ft[5] === 'a 300 m drop', r.ft);
  check('review L1: an oversized sheet is cut to fit (custom actions, options, feature texts)', r.before > r.fit && r.after <= r.fit, [r.before, r.after]);
  check('review L2: an action\'s dice keep only dice characters', r.dice === '3d10', r.dice);
  check('review L3: containers inside each other still show, with their contents', ['Bag of Holding', 'Backpack', 'Potion of Healing', 'Staff of Healing', 'Rope', 'Folded Reef Map'].every(n => r.names.filter(x => x === n).length === 1), r.names);
  check('review L5: an unworn item\'s skill bonus doesn\'t count; "minimum +1" only for Thaumaturge', r.stealth === 3 && r.nature === 1 && r.arcana === 12, [r.stealth, r.nature, r.arcana]);
  check('review sheet: no page errors', !rv.errs.length, rv.errs);
  await rv.close2();

  // ── 2014 Jack of All Trades: every ability check, initiative too ──
  const old = await openSheet(browser, rawSheet('sage-trio-2014', x => { x.classes.forEach(k => { k.definition.sources = [{ sourceId: 1 }]; }); }), 390);
  const o = await old.evaluate(() => ({ init: D.initiative, str: D.checkBonus.str, note: D.initNote, ath: D.skills.find(s => s.name === 'Athletics').bonus }));
  check('2014 Jack of All Trades: +2 on initiative and plain checks too', o.init === 3 && o.str === 1 && o.ath === 1 && /Jack of All Trades/.test(o.note), o);
  // older saved data: no customActions, no cap, no per-class hit points, no opts / hide: still loads and derives
  const back = await old.evaluate(raw => { const c = compact(raw); delete c.customActions; c.inventory.forEach(i => { delete i.cap; delete i.custom; }); c.mods.forEach(m => { delete m.cls; });
    c.feats.forEach(f => { delete f.hide; delete f.opts; }); c.classes.forEach(k => k.features.forEach(f => { delete f.opts; }));
    const x = derive(c); return { hp: x.hpMax, fa: x.featActs.map(a => a.name), feats: x.realFeats.length }; }, RAW);
  check('older saved data: loads, hit points still per Sorcerer level, only Breath Weapon to roll', back.hp === 106 && JSON.stringify(back.fa) === '["Breath Weapon (Fire)"]' && back.feats === 6, back);
  check('2014 sheet: no page errors', !old.errs.length, old.errs);
  await old.close2();

  // ── always-prepared domain spells (D&D Beyond's character answer leaves them out; the web app adds them as
  // dtAlwaysPrepared, web/sheet-boot.js withExtras): the invented Life Domain answer in fixtures/ddb/always-prepared ──
  const AP = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ddb', 'always-prepared', '1103-3.json'), 'utf8')).data;
  const ap = await openSheet(browser, rawSheet('sage-trio-ap', x => {
    const known = JSON.parse(JSON.stringify(x.classSpells[0].spells[0])); known.prepared = false; known.definition.name = 'Shield';   // a Sorcerer's known spell
    x.classSpells.push({ characterClassId: 5001, spells: [known] });
    x.dtAlwaysPrepared = [{ characterClassId: 5003, spells: AP },
    { characterClassId: 5001, spells: [AP[0]] },                 // a "spells known" class (Sorcerer) with one: its own list stays ready
    { characterClassId: 424242, spells: AP }, { characterClassId: 5002, spells: 'odd' }, null]; }), 390, 'dark');   // no such class, odd shapes: nothing
  const a = await ap.evaluate(() => ({ sp: DATA.spells.filter(s => /^(Aid|Bless|Cure Wounds|Lesser Restoration)$/.test(s.name)).map(s => [s.name, s.from, s.always, s.prepared, s.level]),
    sorc: (DATA.spells.find(s => s.name === 'Shield') || {}).prepared === true && (DATA.spells.find(s => s.name === 'Aid').alsoFrom || []).includes('Sorcerer'), cleric: SPELL.casters.find(c => c.cls === 'Cleric'),
    dc: ['Bless', 'Lesser Restoration'].map(n => spellStats(spellBy(n)).dc), json: JSON.stringify(DATA) }));
  check('always prepared: Aid, Bless and Lesser Restoration join the Cleric as always prepared; Cure Wounds (already prepared) once',
    JSON.stringify(a.sp) === JSON.stringify([['Cure Wounds', 'Cleric', false, true, 1], ['Aid', 'Cleric', true, true, 2], ['Bless', 'Cleric', true, true, 1], ['Lesser Restoration', 'Cleric', true, true, 2]]), a.sp);
  check('always prepared: cast with the Cleric\'s save DC (Aid, also the Sorcerer\'s here, takes the better one, as any shared spell)', !!a.cleric && a.dc.every(x => x === a.cleric.dc), [a.dc, a.cleric]);
  check('always prepared: a known-spells class keeps its own spells ready', a.sorc);
  check('always prepared: texts plain (no markup), unknown classes and odd shapes add nothing', !/<\s*[a-zA-Z!/?]/.test(a.json) && /Invented test text: up to three friends/.test(a.json)
    && !/the same spell listed twice/.test(a.json), a.json.length);
  // a failed read (review M1) keeps the stored ones as they were; a feat's copy of a domain spell (with its free
  // casts) is the one kept, not the domain copy (review L4)
  const f = await ap.evaluate(([raw, aps]) => { const keep = DATA.spells.filter(s => s.always && s.from === 'Cleric').map(s => { const c = Object.assign({}, s); delete c.alsoFrom; return c; });
    const one = x => JSON.parse(JSON.stringify(x)), k = one(raw); k.data.dtAlwaysPrepared = [{ characterClassId: 5003, failed: true, keep: one(keep).concat([null, 'x', { name: 7 }]) }];
    const g = one(raw), fb = one(aps[1]); fb.limitedUse = { maxUses: 1, numberUsed: 0, resetType: 2 }; fb.alwaysPrepared = false; g.data.spells = Object.assign({}, g.data.spells, { feat: [fb] });
    g.data.dtAlwaysPrepared = [{ characterClassId: 5003, spells: aps }];
    const pick = c => c.spells.filter(s => s.always || s.granted).map(s => [s.name, s.from, !!s.always, !!s.granted, !!s.lu]);
    return { kept: JSON.stringify(compact(k).spells.filter(s => s.always)) === JSON.stringify(keep), feat: pick(compact(g)) }; }, [RAW, AP]);
  check('always prepared: a failed read keeps the stored ones exactly (odd entries ignored)', f.kept);
  check('always prepared: a feat\'s copy with its free cast wins over the domain copy', JSON.stringify(f.feat) === JSON.stringify([['Bless', 'feat', false, true, true], ['Aid', 'Cleric', true, false, false], ['Lesser Restoration', 'Cleric', true, false, false]]), f.feat);
  await tab(ap, 'spells');
  const sv = await ap.evaluate(() => ({ t: document.querySelector('[data-panel="spells"]').textContent.replace(/\s+/g, ' '),
    names: [...document.querySelectorAll('[data-panel="spells"] .spsec .spell .spn .term')].map(x => x.textContent) }));
  check('Spells tab: Aid, Bless and Lesser Restoration are listed, under the Cleric', ['Aid', 'Bless', 'Lesser Restoration'].every(n => sv.names.includes(n)) && /Aid.{0,80}Cleric/.test(sv.t), sv.names);
  await ap.screenshot({ path: path.join(OUT, 'at03-always-prepared-390.png'), fullPage: true });
  check('always-prepared sheet: no page errors', !ap.errs.length, ap.errs);
  await ap.close2();
});
