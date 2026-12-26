// ➕ Add item: the picker, gear, AC and attack cards, the change list, remove / equip, reload, and the sync drop-off.
// Also the shared item counters (arrows, potions), old trackers carrying over, drinking potions and self-heals, and a
// wand's charges back at dawn by its dice (1d6 + 1) on a long rest, charges on items added here, and 💰 Found something?.
// And the added items stored one by one (§2 S.addm, 10 Nov): the mirror S.added without descriptions, two Ropes added
// separately and one entered in D&D Beyond (only one goes), and the cap of 50 (Add item and Found something? say to
// enter some in D&D Beyond; counters and coins still work), with the tracker's size at the cap, also with a full S.pref and S.ifx (#667).
// And a tracker saved with odd item properties: the sheet opens (26 Dec 2026).
// Run: node tools/test/items.js (after node tools/build.js), or as part of bash tools/test.sh sheets. Uses the built
// test sheets (the web app's sheet) through lib.js; prints PASS/FAIL per check and exits non-zero on a failure.
const fs = require('fs'), path = require('path');
const { check, withBrowser, openSheet, shot, fixtureSheet, wait, DIST, OUT } = require('./lib');
const ADD_MAX_LIVE = 60;   // (§2 ADD_MAX.live: what a merge may hold)
withBrowser(async browser => {
  // ── Add item ─────────────────────────────────────────────────────────────────────────────────────────────
  // Adding gear, a weapon, a +1 weapon on a chosen base, two potions and a shield: AC, attack cards, counts and the
  // change list update; the items survive a reload; remove and equip work. The Rogue / Fighter fixture on desktop,
  // Vexa (trial-mage) on a phone. Both have a higher DEX than STR, which the Rapier +1 check needs.
  for (const [sheet, width] of [['rogue-fighter', 1400], ['trial-mage', 390]]) {
    const p = await openSheet(browser, sheet, width), at = sheet+' @'+width+': ';
    await p.evaluate(() => document.querySelector('[data-tab="gear"]').click()); await p.waitForTimeout(300);
    // Adds one item through the picker: search q, pick n; o.base picks the base weapon, o.qty the count,
    // o.shot takes a screenshot before adding.
    const add = async (q, n, o = {}) => {
      await p.click('[data-act="additem"]'); await p.waitForSelector('#itq');
      await p.fill('#itq', q); await p.click('.irow[data-n="'+n+'"]');
      if (o.base) await p.selectOption('#itbase', o.base);
      for (let i = 1; i < (o.qty||1); i++) await p.click('[data-i="qty"][data-d="1"]');
      if (o.shot) await shot(p, 'additem-'+sheet+'-'+o.shot);
      await p.click('[data-i="add"]'); await p.waitForTimeout(300);
    };
    const ac0 = await p.evaluate(() => D.ac), pot0 = await p.evaluate(() => itemLeft('Potion of Healing'));
    await add('rope', 'Rope', {shot:'rope'});
    await add('longsw', 'Longsword');
    await add('weapon +1', 'Weapon +1', {base:'Rapier', shot:'plus1'});
    await add('heal', 'Potion of Healing', {qty:2});
    await add('shield', 'Shield +1');
    const r = await p.evaluate(() => ({ names: ADDED.map(a => a.inv.name), ac: D.ac, rapier: (D.weapons.find(w => w.name === 'Rapier +1')||{}).hit,
      dex: D.mod.dex, pb: D.pb, cards: [...document.querySelectorAll('[data-panel="combat"] .atk .t')].map(x => x.textContent), ch: changes().map(c => c.t), pots: itemLeft('Potion of Healing') }));
    check(at+'items added', ['Rope','Longsword','Rapier +1','Shield +1'].every(n => r.names.includes(n)), r.names);
    check(at+'Shield +1 adds 3 AC', r.ac === ac0 + 3, [ac0, r.ac]);
    check(at+'Rapier +1 hits for DEX (+ PB if proficient) + 1', [r.dex + 1, r.dex + r.pb + 1].includes(r.rapier), r);
    check(at+'new weapons get attack cards', r.cards.some(t => /Longsword/.test(t)) && r.cards.some(t => /Rapier \+1/.test(t)), r.cards);
    check(at+'Potions of Healing count up (or are added)', r.pots === pot0 + 2, [pot0, r.pots]);
    check(at+'on the change list', r.ch.some(t => t === 'Add Rope') && r.ch.some(t => t === 'Add Rapier +1'), r.ch);
    await p.reload(); await p.waitForTimeout(900);
    check(at+'kept after reload', await p.evaluate(() => ADDED.length) === r.names.length);
    await p.evaluate(() => document.querySelector('[data-tab="gear"]').click()); await p.waitForTimeout(200);
    const rope = await p.evaluate(() => ADDED.find(a => a.inv.name === 'Rope').inv.id);
    await p.click('[data-act="itemdel"][data-id="'+rope+'"]'); await p.click('.mbtns [data-m="1"]'); await p.waitForTimeout(300);
    check(at+'remove', await p.evaluate(() => !ADDED.some(a => a.inv.name === 'Rope')));
    const ls = await p.evaluate(() => ADDED.find(a => a.inv.name === 'Longsword').inv.id);
    await p.click('[data-act="itemeq"][data-id="'+ls+'"]'); await p.waitForTimeout(300);
    check(at+'equip toggle', await p.evaluate(() => ADDED.find(a => a.inv.name === 'Longsword').inv.equipped === false));
    await shot(p, 'additem-'+sheet+'-gear');
    check(at+'no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // ── Item counters (Rogue / Fighter fixture: arrows and potions) ──────────────────────────────────────────
  // Trackers saved before 21 Oct (S.arrows / S.potions) carry over as spent counts; arrows and potions use the
  // shared counter; + gives an arrow back; 🧪 Drink heals and uses one potion.
  {
    const p = await openSheet(browser, 'rogue-fighter', 390);
    const base = await p.evaluate(() => ({ arrows: itemLeft(ARROW_N), pots: itemLeft('Potion of Healing'), key: SKEY, stamp: DATA.syncedAt }));
    await p.evaluate(b => { const s = JSON.parse(localStorage.getItem(b.key)) || {}; Object.assign(s, { stamp: b.stamp, arrows: b.arrows - 3, potions: b.pots - 1, spent: {} }); delete s.base; localStorage.setItem(b.key, JSON.stringify(s)); }, base);
    await p.reload(); await p.waitForTimeout(900);
    const m = await p.evaluate(() => ({ arrows: itemLeft(ARROW_N), pots: itemLeft('Potion of Healing'), old: 'arrows' in S || 'potions' in S, ch: changes().map(c => c.t) }));
    check('old tracker: 3 arrows and 1 potion used carry over', m.arrows === base.arrows - 3 && m.pots === base.pots - 1 && !m.old, { base, m });
    check('old tracker: both on the change list', m.ch.some(t => t.startsWith('Arrows ')) && m.ch.some(t => t.startsWith('Potion of Healing ')), m.ch);
    await p.evaluate(() => document.querySelector('#res').scrollIntoView());
    await p.click('[data-inv="'+(await p.evaluate(() => ARROW_N))+'"][data-d="1"]'); await p.waitForTimeout(200);
    check('+ adds an arrow back', await p.evaluate(() => itemLeft(ARROW_N)) === base.arrows - 2);
    const hp0 = await p.evaluate(() => { S.hp = 10; save(); return S.hp; });
    if (base.pots - 1 > 0) { await p.click('[data-act="useitem"][data-item="Potion of Healing"]'); await p.waitForFunction(h => S.hp > h, hp0, {timeout: 12000}).catch(() => {}); await p.waitForTimeout(300);
      check('🧪 Drink heals and uses one', await p.evaluate(h => S.hp > h && itemLeft('Potion of Healing'), hp0) === base.pots - 2); }
    check('no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // ── Plain ammunition other than arrows ───────────────────────────────────────────────────────────────────
  // A light crossbow shoots crossbow bolts (D&D Beyond's 2014 name), a sling the 2024 list's "Bullets, Sling": each
  // shot uses one of that weapon's own ammunition (until 28 Oct only arrows counted down). With a magic bolt in the
  // bag, the ammunition picker's plain chip shows how many plain bolts are left. The Rogue / Fighter fixture with a
  // crossbow, a sling and their ammunition added (a test variant, written to $OUT).
  {
    const bow = d => d.inventory.find(i => i.name === 'Shortbow'), gear = d => d.inventory.find(i => i.name === 'Arrows');
    const F = fixtureSheet('rogue-fighter', d => {
      d.inventory.push(Object.assign({}, bow(d), { name: 'Light Crossbow', type: 'Light Crossbow', base: 'Light Crossbow', damage: '1d8', props: ['Ammunition', 'Loading', 'Range', 'Two-Handed'], id: 900100901 }),
        Object.assign({}, bow(d), { name: 'Sling', type: 'Sling', base: 'Sling', damage: '1d4', props: ['Ammunition', 'Range'], range: 30, longRange: 120, id: 900100902 }),
        Object.assign({}, gear(d), { name: 'Crossbow Bolts', qty: 20, text: 'Ammunition for a crossbow.', id: 900100903 }),
        Object.assign({}, gear(d), { name: 'Crossbow Bolts, +1', qty: 3, bonus: 1, magic: true, rarity: 'Uncommon', id: 900100904 }),
        Object.assign({}, gear(d), { name: 'Bullets, Sling', qty: 20, text: 'Ammunition for a sling.', id: 900100905 }));
    }, 'rogue-fighter-ammo');
    const p = await openSheet(browser, F, 390);
    const before = await p.evaluate(() => ({ bolts: itemLeft('Crossbow Bolts'), bullets: itemLeft('Bullets, Sling'), arrows: itemLeft(ARROW_N),
      kinds: D.weapons.filter(w => w.ammoKind).map(w => w.name + ':' + w.ammoKind + ':' + plainAmmo(w.ammoKind)) }));
    check('ammo: the crossbow shoots plain Crossbow Bolts, the sling Bullets, Sling', before.kinds.includes('Light Crossbow:Bolt:Crossbow Bolts') && before.kinds.includes('Sling:Bullet:Bullets, Sling'), before);
    await p.evaluate(() => attackSetup('Light Crossbow')); await p.waitForTimeout(400);
    check('ammo: the plain-bolts chip shows how many are left', await p.evaluate(n => { const c = document.querySelector('#dock [data-act="ammo"][data-n=""] .cost'); return !!c && +c.textContent === n; }, before.bolts));
    await p.click('#dock .atkopt.norm'); await wait(p);
    await p.evaluate(() => closeRoll()); await p.waitForTimeout(600);
    await p.evaluate(() => startAttack(D.weapons.find(w => w.name === 'Sling'), { mode: 'norm' })); await wait(p);
    const after = await p.evaluate(() => ({ bolts: itemLeft('Crossbow Bolts'), magic: itemLeft('Crossbow Bolts, +1'), bullets: itemLeft('Bullets, Sling'), arrows: itemLeft(ARROW_N), fired: S.fired || 0, ch: changes().map(c => c.t) }));
    check('ammo: a crossbow shot uses one bolt (not a magic one, not an arrow)', after.bolts === before.bolts - 1 && after.magic === 3 && after.arrows === before.arrows, { before, after });
    check('ammo: a sling shot uses one sling bullet', after.bullets === before.bullets - 1, { before, after });
    check('ammo: both on the change list; arrow recovery untouched', after.ch.some(t => t.startsWith('Crossbow Bolts ')) && after.ch.some(t => t.startsWith('Bullets, Sling ')) && after.fired === 0, after);
    check('ammo: no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // ── Healing (Dagny Stoutreed) ───────────────────────────────────────────────────────────────────────────────
  // Dagny Stoutreed: every healing potion size can be drunk, with its own dice
  {
    const p = await openSheet(browser, 'stoutreed', 390);
    const r = await p.evaluate(() => potionNames().map(n => n+' '+potionDice(n)));
    check('Dagny Stoutreed: three potion sizes with their dice', JSON.stringify(r) === JSON.stringify(['Potion of Healing (Greater) 4d4+4','Potion of Healing (Superior) 8d4+8','Potion of Healing 2d4+2']), r);
    await p.evaluate(() => { S.hp = 10; save(); document.querySelector('#res').scrollIntoView(); });
    await p.click('[data-act="useitem"][data-item="Potion of Healing (Superior)"]'); await p.waitForFunction(() => S.hp > 10, null, {timeout: 12000}).catch(() => {}); await p.waitForTimeout(300);
    check('the hearts burst shows the HP gained', await p.evaluate(() => /^\+\d+ HP$/.test(HEAL_WORD)));
    check('Superior potion heals 16–40', await p.evaluate(() => S.hp >= 26 && S.hp <= 50 && itemLeft('Potion of Healing (Superior)') === 0 && changes().some(c => c.t === 'Potion of Healing (Superior) 1 → 0')));
    // healing spell → ❤️ Heal myself: HP up by what was rolled (capped at max), hearts show it
    await p.evaluate(() => { S.hp = 100; save(); closeRoll(); }); await p.waitForTimeout(700);
    await p.evaluate(() => castSpell('Cure Wounds')); await p.waitForTimeout(500);
    await p.click('#dock [data-act="castat"]'); await p.waitForFunction(() => document.querySelector('#dock [data-act="healself"]'), null, {timeout: 12000});
    await p.click('#dock [data-act="healself"]'); await p.waitForTimeout(300);
    check('Heal myself: HP up, button shows the HP gained', await p.evaluate(() => S.hp > 100 && /\+\d+ HP/.test(document.querySelector('#dock [data-act="healself"]').innerText) && HEAL_WORD === '+'+(S.hp-100)+' HP'));
    // Wholeness of Body (Monk): a rolled self-heal from its tracker
    await p.evaluate(() => { S.hp = 50; save(); closeRoll(); document.querySelector('#res').scrollIntoView(); }); await p.waitForTimeout(700);
    await p.evaluate(() => { S.wholeness = 0; save(); paintRes(); });
    await p.click('[data-act="resbtn"][data-k="wholeness"]'); await p.waitForFunction(() => S.hp > 50, null, {timeout: 12000}).catch(() => {});
    check('Wholeness of Body heals 1d8+1 and spends its use', await p.evaluate(() => S.hp >= 52 && S.hp <= 59 && S.wholeness === 1));
    check('no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // ── Wands and staffs: charges back at dawn (the long rest) by D&D Beyond's dice ─────────────────────────────
  // A Wand of Magic Missiles (7 charges, 1d6 + 1 back) and a ring that gets all its charges back, on a counter of
  // their own (itemCharges, §2); a long rest rolls the wand's dice and gives the ring all back. Junk in a stored
  // "back" (another device's data) means all back. The AppTester-04 report of 8 Nov.
  {
    const p = await openSheet(browser, 'rogue-fighter', 390);
    const w = await p.evaluate(() => {
      const it = (name, uses, filter) => ({ id: name, name, filter: filter || 'Wand', qty: 1, magic: true, props: [], uses, text: '' });
      const c = itemCharges([it('Wand of Magic Missiles', { max: 7, used: 5, back: '1d6+1' }), it('Ring of Rain', { max: 3, used: 3 }, 'Ring'),
        it('Wand of Junk', { max: 4, used: 1, back: '<b>1d6</b>' }), it('Staff of Odd', { max: 4, used: 1, back: 7 }, 'Staff')], RES.map(r => r.key));
      RES.push(...c); c.forEach(r => { S[r.key] = r.used; });
      const rnd = Math.random; Math.random = () => 0;   // (every die shows 1: the wand gets 1 + 1 = 2 back)
      try { finishLongRest(); } finally { Math.random = rnd; }
      const out = { back: c.map(r => r.back || null), desc: c[0].desc, after: c.map(r => S[r.key]) };
      c.forEach(r => RES.splice(RES.indexOf(r), 1)); return out; });
    check('wand: 1d6 + 1 back at dawn on its counter, junk in a stored "back" means all back', JSON.stringify(w.back) === '["1d6+1",null,null,null]' && /1d6 \+ 1 back at dawn/.test(w.desc), w);
    check('long rest: the wand rolled 1d6 + 1 = 2 (5 used → 3), the others all back', JSON.stringify(w.after) === '[3,0,0,0]', w);
    check('no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // ── Charges on items added here (8 Nov) ───────────────────────────────────────────────────────────────────
  // A Staff of Healing picked through ➕ Add item gets the same 🪄 counter as an imported one (the item list's ch /
  // chb: 10 charges, 1d6 + 4 back at dawn), and the long rest rolls its dice. A Rope gets none.
  {
    const p = await openSheet(browser, 'trial-mage', 390);
    await p.evaluate(() => document.querySelector('[data-tab="gear"]').click()); await p.waitForTimeout(300);
    await p.click('[data-act="additem"]'); await p.waitForSelector('#itq');
    await p.fill('#itq', 'staff of heal'); await p.click('.irow[data-n="Staff of Healing"]'); await p.click('[data-i="add"]'); await p.waitForTimeout(300);
    const c = await p.evaluate(() => { const r = RES.find(x => x.key === 'i_' + slug('Staff of Healing')), inv = ADDED.find(a => a.inv.name === 'Staff of Healing').inv;
      return { r: r && { max: r.max, back: r.back, desc: r.desc, emoji: r.emoji }, uses: inv.uses, rope: itemUses({ n: 'Rope', k: 'gear' }), junk: itemUses({ n: 'X', ch: 99 }),
        rows: [...document.querySelectorAll('.resrow b')].filter(b => b.textContent === 'Staff of Healing').length,
        gear: [...document.querySelectorAll('.item.added')].map(e => e.textContent).find(t => /Staff of Healing/.test(t)) || '' }; });
    check('added Staff of Healing: 🪄 counter of 10, 1d6 + 4 back at dawn', c.r && c.r.max === 10 && c.r.back === '1d6+4' && c.r.emoji === '🪄' && /1d6 \+ 4 back at dawn/.test(c.r.desc), c);
    check('its stored uses are D&D Beyond\'s shape; a Rope and junk get none', JSON.stringify(c.uses) === '{"max":10,"used":0,"back":"1d6+4"}' && c.rope === null && c.junk === null, c);
    check('the counter shows on the sheet (Action resources), and "10/10 uses" on its Gear row', c.rows > 0 && /10\/10 uses/.test(c.gear), c);
    const lr = await p.evaluate(() => { const k = 'i_' + slug('Staff of Healing'); S[k] = 8; save();
      const rnd = Math.random; Math.random = () => 0; try { finishLongRest(); } finally { Math.random = rnd; } return S[k]; });
    check('long rest rolls 1d6 + 4 = 5 back (8 used → 3)', lr === 3, lr);
    await p.reload(); await p.waitForTimeout(900);
    check('counter and its count kept after reload', await p.evaluate(() => { const r = RES.find(x => x.key === 'i_' + slug('Staff of Healing')); return !!r && S[r.key] === 3; }));
    check('no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // ── 💰 Found something? (quick loot at the table, 8 Nov) ──────────────────────────────────────────────────
  // From the Gear tab: a list item by its suggestion (Rope ×2), a name of your own, coins straight into the purse,
  // a potion the sheet already counts (its counter goes up, no new entry), and a magic weapon that needs a base
  // (pointed to ➕ Add item). Everything lands on the "To enter in D&D Beyond" list; reload keeps it. Phone and
  // laptop width, light and dark, with screenshots.
  for (const [width, scheme] of [[390, 'dark'], [1100, 'light']]) {
    const p = await openSheet(browser, 'rogue-fighter', width, scheme), at = 'loot @'+width+' '+scheme+': ';
    await p.evaluate(() => document.querySelector('[data-tab="gear"]').click()); await p.waitForTimeout(300);
    const s0 = await p.evaluate(() => ({ gp: S.coins.gp || 0, n: ADDED.length, pots: itemLeft('Potion of Healing') }));
    const open = async () => { await p.click('[data-act="foundloot"]'); await p.waitForSelector('#lootname'); };
    await open();
    check(at+'Stow it is off until there is something to stow', await p.evaluate(() => document.querySelector('[data-l="stow"]').disabled));
    await p.fill('#lootname', 'rop');
    const sugs = await p.evaluate(() => [...document.querySelectorAll('.lootsug')].map(b => b.dataset.n));
    check(at+'suggestions from the item list', sugs.includes('Rope') && sugs.length <= 6, sugs);
    await p.click('.lootsug[data-n="Rope"]'); await p.click('[data-l="qty"][data-d="1"]');
    await p.fill('#lootcoins', '30');
    await shot(p, 'loot-'+width+'-'+scheme+'-form');
    const geo = await p.evaluate(() => { const b = document.querySelector('.lootbox').getBoundingClientRect(), stow = document.querySelector('[data-l="stow"]').getBoundingClientRect(), cancel = document.querySelector('.lootbox .mbtns [data-l="close"]').getBoundingClientRect();
      const small = [...document.querySelectorAll('.lootbox button, .lootbox input')].filter(e => e.offsetHeight < 44 && !e.classList.contains('x2')).map(e => e.outerHTML.slice(0, 60));
      return { fits: b.left >= 0 && b.right <= innerWidth, right: stow.left > cancel.left, small, what: document.querySelector('#lootwhat').textContent }; });
    check(at+'window fits, Stow it on the right, 44 px controls', geo.fits && geo.right && !geo.small.length, geo);
    check(at+'says it is from the item list', /item list/.test(geo.what), geo.what);
    await p.click('[data-l="stow"]'); await p.waitForTimeout(300);
    const r1 = await p.evaluate(() => ({ rope: (ADDED.find(a => a.inv.name === 'Rope') || {}).inv, gp: S.coins.gp, log: S.coinLog.slice(-1)[0], said: (document.querySelector('.lootsaid') || {}).textContent, ch: changes().map(c => c.t) }));
    check(at+'Rope ×2 added like ➕ Add item (pack, not equipped)', r1.rope && r1.rope.qty === 2 && r1.rope.added && r1.rope.inPack && !r1.rope.equipped, r1.rope);
    check(at+'30 gp into the purse, with a coin log line', r1.gp === s0.gp + 30 && r1.log === '+30 gp', r1);
    check(at+'both on the To enter in D&D Beyond list', r1.ch.includes('Add 2× Rope') && r1.ch.some(t => /^Gold .*\(\+30 gp\)$/.test(t)), r1.ch);
    check(at+'a line on the New gear card says what was stowed', /Rope/.test(r1.said || '') && /30 gp/.test(r1.said || ''), r1.said);
    await shot(p, 'loot-'+width+'-'+scheme+'-stowed');
    // a name of your own, no coins; then a potion the sheet already counts
    await open(); await p.fill('#lootname', '  Strange <blue> gem ');
    check(at+'own name: says it goes in the backpack', /backpack/.test(await p.textContent('#lootwhat')));
    await p.press('#lootname', 'Enter'); await p.waitForTimeout(300);
    await open(); await p.fill('#lootname', 'potion of healing'); await p.click('[data-l="stow"]'); await p.waitForTimeout(300);
    const r2 = await p.evaluate(() => ({ gem: (ADDED.find(a => /gem/.test(a.inv.name)) || {}).inv, n: ADDED.length, pots: itemLeft('Potion of Healing') }));
    check(at+'own item: name cleaned, an added entry in the pack', r2.gem && r2.gem.name === 'Strange ‹blue> gem' && r2.gem.inPack && r2.gem.filter === 'Other Gear', r2.gem);
    check(at+'a potion the sheet counts: its counter goes up, no new entry', r2.pots === s0.pots + 1 && r2.n === s0.n + 2, [s0, r2]);
    // needs a base: pointed to ➕ Add item, nothing stowed
    await open(); await p.fill('#lootname', 'Weapon +1');
    const nb = await p.evaluate(() => ({ off: document.querySelector('[data-l="stow"]').disabled, t: document.querySelector('#lootwhat').textContent }));
    check(at+'a magic weapon on a base: Stow it off, points to Add item', nb.off && /Add item/.test(nb.t), nb);
    // #525: Tab and Shift+Tab stay inside the window (aria-modal), here and in ➕ Add item's picker (list and details)
    const tabStays = async sel => { const n = await p.$$eval(sel + ' button, ' + sel + ' input, ' + sel + ' select, ' + sel + ' textarea, ' + sel + ' a[href]', l => l.length) + 2;   // round once, and past the ends
    for (const back of [false, true]) for (let i = 0; i < n; i++) { await p.keyboard.press(back ? 'Shift+Tab' : 'Tab');
      if (!await p.evaluate(s => { const w = document.querySelector(s); return !!w && w.contains(document.activeElement); }, sel)) return false; } return true; };
    check(at+'#525: Tab stays inside Found something?', await tabStays('.lootmodal'));
    await p.keyboard.press('Escape');
    check(at+'Escape closes', await p.evaluate(() => !document.querySelector('.lootmodal')));
    await p.click('[data-act="additem"]'); await p.waitForSelector('#itq'); await p.fill('#itq', 'rope');
    check(at+'#525: Tab stays inside ➕ Add item (the list)', await tabStays('.itemmodal'));
    await p.click('.irow'); await p.waitForSelector('[data-i="add"]');
    check(at+'#525: …and its item details', await tabStays('.itemmodal'));
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    check(at+'#525: Escape steps back from the details, then closes, focus back on the page', await p.evaluate(() => !document.querySelector('.itemmodal') && document.activeElement !== document.body));
    await p.reload(); await p.waitForTimeout(900);
    check(at+'kept after reload', await p.evaluate(gp => ADDED.some(a => a.inv.name === 'Rope') && S.coins.gp === gp, s0.gp + 30));
    check(at+'no page errors', !p.errs.length, p.errs); await p.close2();
  }
  // ── Sync drop-off ────────────────────────────────────────────────────────────────────────────────────────
  // A sync where D&D Beyond now lists one of two added items: that one goes, the other stays. Uses a copy of
  // trial-brute.html in $OUT with a newer syncedAt and a Rope in its data.
  const src = fs.readFileSync(path.join(DIST, 'trial-brute.html'), 'utf8'), F = path.join(OUT, 'synctest.html');
  fs.writeFileSync(F, src);
  const p = await openSheet(browser, F);
  await p.evaluate(() => { const L = n => ({ inv:{ id:'add-'+n, name:n, qty:1, filter:'Other Gear', inPack:true, props:[], added:true }, had: ddbQty(n), at:1 }); S.added = [L('Rope'), L('Crowbar')]; save(); });
  const m = src.match(/(<script id="trial-brute-data" type="application\/json">)([\s\S]*?)(<\/script>)/), d = JSON.parse(m[2]);
  d.syncedAt = new Date().toISOString(); d.inventory.push(Object.assign({}, d.inventory[0], { id: 999, name: 'Rope', qty: 1, equipped: false, filter: 'Other Gear', inPack: true }));
  fs.writeFileSync(F, src.replace(m[0], m[1]+JSON.stringify(d)+m[3]));
  await p.reload(); await p.waitForTimeout(900);
  check('sync: Rope (now in D&D Beyond) dropped, Crowbar kept', await p.evaluate(() => ADDED.map(a => a.inv.name).join() === 'Crowbar'));
  await p.close2();

  // ── Used at the table before it's in D&D Beyond, then a sync (todo: "added consumable comes back after a sync") ──
  // A Candle added here and lit (used up), an Oil ×3 with one used, neither entered in D&D Beyond (the fixture lists
  // neither). The sync resets S.spent, but the added entries stay until D&D Beyond lists them: the used-up Candle must
  // not come back as a new "Add Candle" line with a full count, and the Oil must stay at 2, not return to 3.
  { const F2 = path.join(OUT, 'synctest-used.html'); fs.writeFileSync(F2, src);
    const q = await openSheet(browser, F2);
    const pre = await q.evaluate(() => { const L = (n, qty) => { const inv = invFrom({ n, k: 'gear', d: '' }, null, qty, false); return [inv.id, { inv, had: ddbQty(n), at: Date.now() }]; };
      const [ci, c] = L('Candle', 1), [oi, o] = L('Oil', 3); addSet({ [ci]: c, [oi]: o }); save(); addedChanged();
      const listed = ddbQty('Candle') + ddbQty('Oil'); useItem('Candle'); useItem('Oil');
      return { listed, candle: itemLeft('Candle'), oil: itemLeft('Oil'), ch: changes().map(x => x.t) }; });
    check('used before sync: not in D&D Beyond; Candle used up (0 left), Oil 2 left', pre.listed === 0 && pre.candle === 0 && pre.oil === 2, pre);
    check('…used-up Candle is off the change list, Oil is told as 2', !pre.ch.some(t => /Candle/.test(t)) && pre.ch.some(t => /2/.test(t) && /Oil/.test(t)), pre.ch);
    const m2 = src.match(/(<script id="trial-brute-data" type="application\/json">)([\s\S]*?)(<\/script>)/), d2 = JSON.parse(m2[2]);
    d2.syncedAt = new Date(Date.now() + 60000).toISOString();   // a newer sync; D&D Beyond still lists neither
    fs.writeFileSync(F2, src.replace(m2[0], m2[1] + JSON.stringify(d2) + m2[3]));
    await q.reload(); await q.waitForTimeout(900);
    const post = await q.evaluate(() => ({ synced: S.stamp === DATA.syncedAt, spent: S.spent, candle: itemLeft('Candle'), oil: itemLeft('Oil'), ch: changes().map(x => x.t), added: ADDED.map(a => a.inv.name + '×' + a.inv.qty) }));
    check('after the sync: it really was a fresh sync (spent reset)', post.synced && !Object.keys(post.spent).length, post);
    check('after the sync: the used-up Candle stays used up (not back as ×1)', post.candle === 0 && !post.ch.some(t => /Candle/.test(t)), post);
    check('after the sync: the Oil stays at 2 (not back to 3)', post.oil === 2, post);
    check('after the sync: no page errors', !q.errs.length, q.errs); await q.close2();
  }
  // …and the other ways uses reach S.spent (independent review, 10 Nov): a top-up (a find counted below zero), two entries
  // of one name, more used than there were, and an item D&D Beyond does list (unchanged: its count follows D&D Beyond).
  { const F3 = path.join(OUT, 'synctest-used2.html'); fs.writeFileSync(F3, src);
    const q = await openSheet(browser, F3);
    const pre = await q.evaluate(() => { const L = (n, qty) => { const inv = invFrom({ n, k: 'gear', d: '' }, null, qty, false); return [inv.id, { inv, had: ddbQty(n), at: Date.now() + (qty === 3 ? 5 : 0) }]; };
      const [ci, c] = L('Candle', 1), [o2, a] = L('Oil', 2), [o3, b] = L('Oil', 3), [ri, r] = L('Rations', 1); addSet({ [ci]: c, [o2]: a, [o3]: b, [ri]: r }); save(); addedChanged();   // (as ➕ Add item does, so the inventory counts them)
      const topped = stowItem({ n: 'Candle', k: 'gear', d: '' }, null, 1, false);   // true: counted into S.spent, no new entry
      S.spent = Object.assign({}, S.spent, { Oil: 3, Rations: 1, Rope: 4 }); save(); addedChanged();
      return { listed: ddbQty('Candle') + ddbQty('Oil'), rations: ddbQty('Rations'), topped, candle: itemLeft('Candle'), oil: itemLeft('Oil'), spent: S.spent }; });
    check('used before sync (more ways): top-up counts 2 Candles, 5 Oil less 3 used = 2', pre.listed === 0 && pre.rations > 0 && pre.topped === true && pre.candle === 2 && pre.oil === 2, pre);
    const m3 = src.match(/(<script id="trial-brute-data" type="application\/json">)([\s\S]*?)(<\/script>)/), d3 = JSON.parse(m3[2]);
    d3.syncedAt = new Date(Date.now() + 120000).toISOString();
    fs.writeFileSync(F3, src.replace(m3[0], m3[1] + JSON.stringify(d3) + m3[3]));
    await q.reload(); await q.waitForTimeout(900);
    const post = await q.evaluate(() => ({ synced: S.stamp === DATA.syncedAt, spent: S.spent, candle: itemLeft('Candle'), oil: itemLeft('Oil'), rations: ADDED.filter(a => a.inv.name === 'Rations').map(a => a.inv.qty),
      oilEntries: ADDED.filter(a => a.inv.name === 'Oil').map(a => a.inv.qty), bad: ADDED.filter(a => !(a.inv.qty >= 1)).length, gone: Object.values(S.addm).filter(v => 'gone' in v).length }));
    check('after the sync: the top-up stays (2 Candles)', post.synced && post.candle === 2, post);
    check('after the sync: two Oil entries, 3 used: the first (×2) is gone and the second is ×2', post.oilEntries.join() === '2' && post.oil === 2 && post.gone === 1, post);
    check('after the sync: an item D&D Beyond lists is left as it was, and no entry with less than one', post.rations.join() === '1' && post.bad === 0, post);
    // reloading the same sync again changes nothing (the fold ran once, when the stamp changed)
    await q.reload(); await q.waitForTimeout(900);
    const again = await q.evaluate(() => ({ candle: itemLeft('Candle'), oil: itemLeft('Oil'), added: ADDED.map(a => a.inv.name + '×' + a.inv.qty).sort().join() }));
    check('reloading the same sync does not fold again', again.candle === 2 && again.oil === 2, again);
    check('no page errors (more ways)', !q.errs.length, q.errs); await q.close2();
  }

  // ── A tracker saved with odd items (26 Dec 2026) ─────────────────────────────────────────────────────────
  // Item properties that aren't texts, and extra damage dice that aren't a list, stopped the sheet at its start, also
  // after a reload. It opens, both weapons are there with their real properties, and the save it makes is clean.
  { const q = await openSheet(browser, 'trial-mage', 390);
    const key = await q.evaluate(() => { save(); return PACK.id + '-play-' + DATA.id + STORE_SFX; });
    await q.addInitScript(key => { if (sessionStorage.getItem('odd')) return; const s = JSON.parse(localStorage.getItem(key)), W = (id, o) => { s.addm[id] = { inv: Object.assign({ id, name: 'Odd ' + id, filter: 'Weapon', qty: 1, damage: '1d6', dmgType: 'Piercing', attackType: 1, category: 1, range: 5 }, o), had: 0, at: Date.now(), t: Date.now() }; };
      s.addm = s.addm || {}; W('add-odd1', { props: [1, 'Finesse', null] }); W('add-odd2', { props: [], xdmg: 5 }); W('add-odd3', { props: [], type: { toString: 1, valueOf: 1 }, damage: { toString: 1, valueOf: 1 } });
      localStorage.setItem(key, JSON.stringify(s)); sessionStorage.setItem('odd', '1'); }, key);
    await q.reload(); await q.waitForTimeout(900);
    const o = await q.evaluate(key => { try { save(); return { w: D.weapons.filter(w => /^Odd /.test(w.name)).map(w => w.name + ':' + w.finesse).sort(), props: JSON.parse(localStorage.getItem(key)).addm['add-odd1'].inv.props, tab: !!document.querySelector('[data-tab="gear"]') }; } catch (e) { return String(e); } }, key);
    check('a tracker with odd item properties and damage dice: the sheet opens, the weapons are there, the next save is clean', JSON.stringify(o) === '{"w":["Odd add-odd1:true","Odd add-odd2:false","Odd add-odd3:false"],"props":["Finesse"],"tab":true}', o);
    check('no page errors (odd items)', !q.errs.length, q.errs); await q.close2(); }

  // ── Added items one by one (§2 S.addm) ───────────────────────────────────────────────────────────────────
  { const q = await openSheet(browser, 'trial-mage', 390);
    await q.evaluate(() => showTab('gear')); await q.waitForTimeout(200);
    const m = await q.evaluate(() => { const inv = invFrom({ n: 'Odd Bell', k: 'gear', d: 'An invented bell text.' }, null, 1, false); addSet({ [inv.id]: { inv, had: 0, at: Date.now() } }); save(); addedChanged();
      const id = inv.id; return { mirror: (S.added.find(a => a.inv.id === id) || { inv: {} }).inv, live: (ADDED.find(a => a.inv.id === id) || { inv: {} }).inv.text, stored: S.addm[id] && S.addm[id].inv.text, t: S.addm[id] && S.addm[id].t, at: S.at['addm.' + id], atAdded: S.at.added }; });
    check('added items: S.addm keeps the description, the mirror S.added leaves it out, ADDED (this page) has it', m.mirror.name === 'Odd Bell' && !('text' in m.mirror) && m.live === 'An invented bell text.' && m.stored === m.live, m);
    check('…the entry carries its change time, the same as S.at\'s, and newer than the mirror\'s (an older page\'s change is told apart by that)', m.t > 0 && m.t === m.at && m.at > m.atAdded, m);
    // two Ropes added separately (had 0 each), then D&D Beyond lists one: only the first goes, the second counts from there
    const g = await q.evaluate(() => { const R = (id, at) => ({ inv: { id, name: 'Invented Rope', qty: 1, props: [] }, had: 0, at });
      const ddb = DDB_INV.slice(); DDB_INV.push({ id: 991, name: 'Invented Rope', qty: 1 });
      try { const once = keepAdded([R('add-r2', 20), R('add-r1', 10)]), twice = keepAdded(once); return { once: once.map(a => a.inv.id + ':' + a.had).join(), twice: twice.map(a => a.inv.id + ':' + a.had).join() }; }
      finally { DDB_INV.length = 0; ddb.forEach(i => DDB_INV.push(i)); } });
    check('two Ropes added separately, one entered in D&D Beyond: only the first added goes, the other stays (and stays on the next load)', g.once === 'add-r2:1' && g.twice === 'add-r2:1', g);
    // The cap and the tracker's size there, in UTF-8 bytes as the server counts them (its limit: 256 KB), worst case
    // (independent review, 10 Nov): +1 magic weapons on a base, with find / pick and descriptions full of ’ “ —, the
    // most tombstones kept, and a busy rest of tracker (a full plan, 20 coin log lines, 40 dropped items, 40 used
    // counts, a Clear snapshot). At 50 (what ➕ Add item allows) and 60 (what a merge of two phones may hold).
    const fill = n => q.evaluate(n => { const now = Date.now(), B = s => new TextEncoder().encode(JSON.stringify(s)).length;
      const txt = 'You have a +1 bonus to attack and damage rolls made with this magic weapon. It’s light, and it’s “finesse”; while you hold it you can’t be surprised — '.repeat(3);
      const base = { n: 'Longsword', k: 'weapon', w: 3, dmg: '1d8', dt: 'Slashing', p: ['Versatile', 'Sap', 'Heavy', 'Two-Handed'], r: 5, lr: null, at: 'Melee', cat: 'Martial' };
      S.addm = {}; S.added = []; save(); const ch = {};
      for (let i = 0; i < n; i++) { const inv = invFrom({ n: 'Weapon, +1 variant ' + i, k: 'magic', b: 1, rar: 'Uncommon', d: txt, ch: 3, chb: '1d3' }, base, 1, true);
        inv.id = 'add-' + (now + i * 1000).toString(36) + 'ab' + String(i).padStart(2, '0'); ch[inv.id] = { inv, had: 0, at: now + i, find: base.n, pick: '{{plain:gear.add.theVersion bonus=1}}' }; }
      addSet(ch); save();
      const m2 = Object.assign({}, S.addm); for (let i = 0; i < ADD_MAX.gone; i++) m2['add-' + (now - i * 1000).toString(36) + 'zz' + String(i % 100).padStart(2, '0')] = { gone: now - i };
      S.addm = addClean(m2); S.added = addRows(S.addm, true); save();
      S.plan = {}; for (let i = 0; i < 60; i++) S.plan['l' + i] = 'x'.repeat(60);
      S.coinLog = Array.from({ length: 20 }, (_, i) => '+' + i + '00 gp from the dragon hoard');
      for (let i = 0; i < 40; i++) { S.spent['Some consumable ' + i] = i; S.gear = S.gear || {}; S.gear[1000000 + i + ':lost'] = 1; }
      S.base = snapshotBase(); save(); addedChanged();
      return { live: ADDED.length, full: addFull(), bytes: B(S), addm: B(S.addm), mirror: B(S.added), at: B(S.at) }; }, n);
    const cap60 = await fill(ADD_MAX_LIVE), cap = await fill(50);
    console.log('   tracker size, worst case (bytes): 50 added weapons ' + cap.bytes + ' (addm ' + cap.addm + ', mirror ' + cap.mirror + ', change times ' + cap.at + '); 60 after a merge ' + cap60.bytes + '; the server keeps up to 256 KB');
    check('cap: 50 added magic weapons (60 after a merge), the most tombstones and a busy tracker stay under 150 KB (UTF-8 bytes; the server keeps 256 KB)', cap.live === 50 && cap.full && cap60.live === 60 && cap.bytes <= 150000 && cap60.bytes <= 150000, { cap, cap60 });
    // …and on top of that the two synced maps that came later (#667, review of the #630 + #627 merge): a full S.pref
    // (PREF_MAX.all, the biggest lists it keeps) and the most S.ifx (IFX_MAX.n items with every effect, their change
    // times, and as many removal times), with 60 added items: still under playFits' limit (PLAY_BYTES, 250 KB).
    await q.evaluate(() => { const now = Date.now(), list = n => Array.from({ length: 48 }, (_, i) => ('Card “' + n + '” ’ — ' + i + ' ').padEnd(150, 'x'));
      window.__keep667 = JSON.parse(JSON.stringify({ pref: S.pref, ifx: S.ifx, at: S.at }));
      S.pref = keepPref({ wOrder: list('w'), skOrder: list('sk'), spFav: list('sp'), cbFav: list('cb'), gearFav: list('g'), qrFav: list('qr'), diceOrder: list('d').slice(0, 3), rolling: 'throw', askAdv: true });
      Object.keys(S.pref).forEach(k => { S.at['pref.' + k] = now; });
      S.ifx = {}; for (let i = 0; i < IFX_MAX.n; i++) { const id = String(1000000000 + i);
        S.ifx[id] = { on: 1, o: 'werewolf-hybrid-form-' + String(i).padStart(9, '0'), f: 1, c: IFX_T.slice(0, IFX_MAX.c).map(t => [t, -IFX_MAX.v]) };
        S.at['ifx.' + id] = now; S.at['ifx.' + (2000000000 + i)] = now - i; }
      S.ifx = keepIfx(S.ifx); save(); });
    await fill(ADD_MAX_LIVE);
    const worst = await q.evaluate(() => { const B = s => new TextEncoder().encode(JSON.stringify(s)).length;
      return { bytes: playBytes(S), limit: PLAY_BYTES, prefAll: PREF_MAX.all, ifxMax: IFX_MAX.n, pref: B(S.pref), ifx: Object.keys(S.ifx).length, ifxBytes: B(S.ifx), at: B(S.at), live: ADDED.length }; });
    console.log('   tracker size, worst case with a full S.pref and S.ifx (bytes): ' + worst.bytes + ' (pref ' + worst.pref + ', ifx ' + worst.ifxBytes + ', change times ' + worst.at + '); playFits allows ' + worst.limit);
    check('cap: a full S.pref (PREF_MAX.all) and the most S.ifx with their change and removal times, on top of 60 added weapons, stay under playFits\' limit (PLAY_BYTES)',
      worst.pref > worst.prefAll - 2000 && worst.ifx === worst.ifxMax && worst.live === 60 && worst.bytes <= worst.limit, worst);
    await q.evaluate(() => { const k = window.__keep667; S.pref = k.pref; S.ifx = k.ifx; S.at = k.at; delete window.__keep667; save(); });
    await fill(50);
    await q.click('[data-act="additem"]'); await q.waitForSelector('.addfull');
    const pick = await q.evaluate(() => ({ t: document.querySelector('.addfull').textContent, list: !!document.querySelector('#itq') }));
    await shot(q, 'addm-cap-additem-390');
    check('cap: ➕ Add item says to enter some in D&D Beyond and sync, no item list', /50 items added here/.test(pick.t) && /Enter some of them in D&D Beyond and sync/.test(pick.t) && !pick.list, pick);
    await q.click('.ibox [data-i="close"]'); await q.waitForTimeout(200);
    await q.click('[data-act="foundloot"]'); await q.waitForSelector('#lootname'); await q.waitForTimeout(300);
    await q.fill('#lootname', 'Rope');
    const l1 = await q.evaluate(() => ({ t: document.querySelector('#lootwhat').textContent, off: document.querySelector('[data-l="stow"]').disabled }));
    await q.fill('#lootcoins', '7');
    const l2 = await q.evaluate(() => !document.querySelector('[data-l="stow"]').disabled), gp0 = await q.evaluate(() => S.coins.gp);
    await q.click('[data-l="stow"]'); await q.waitForTimeout(300);
    const l3 = await q.evaluate(() => ({ n: ADDED.length, rope: ADDED.some(a => a.inv.name === 'Rope'), gp: S.coins.gp }));
    check('cap: Found something? says so for a new item and won\'t stow it; with coins found the coins still go in', /50 items added here/.test(l1.t) && l1.off && l2 && l3.n === 50 && !l3.rope && l3.gp === gp0 + 7, { l1, l2, l3 });
    // too big for the server: the oldest tombstones go first; still too big, nothing is sent and a toast says why
    const guard = await q.evaluate(async () => { let sets = 0; const keepDb = DB;
      DB = { doc: () => ({ get: async () => ({ exists: false }), set: async () => { sets++; } }) };
      const m = Object.assign({}, S.addm), now = Date.now(); for (let i = 0; i < 100; i++) m['add-g' + i] = { gone: now - 1000 - i }; S.addm = addClean(m); S.added = addRows(S.addm, true);
      S.coinLog = []; while (playBytes(S) <= PLAY_BYTES + 1500) S.coinLog.push('+' + S.coinLog.length + ' gp ' + 'y'.repeat(60)); save(); const before = playBytes(S);
      await pushPlay(); const one = { sets, gone: Object.values(S.addm).filter(v => v.gone).length, bytes: playBytes(S) };
      S.coinLog = Array.from({ length: 4000 }, (_, i) => '+' + i + ' gp ' + 'y'.repeat(60)); save(); await pushPlay();
      const toast = [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ');
      DB = keepDb; S.coinLog = []; save();
      return { before, one, sets, toast }; });
    check('too big for the server (> 250,000 bytes): the oldest tombstones go first and it\'s sent; still too big, nothing is sent and a toast says why',
      guard.before > 250000 && guard.one.sets === 1 && guard.one.bytes <= 250000 && guard.one.gone < 100 && guard.sets === 1 && /too full to sync/.test(guard.toast), guard);
    check('…no page errors', !q.errs.length, q.errs);
    await q.close2(); }
});
