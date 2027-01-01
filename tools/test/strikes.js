// The class strikes and the 2024 Divine Favor on the damage step (#1250; Menno, 31 Dec: "go over every single rune or
// spell, or action like this and do the same"). Invented characters, both rules editions, on the public try-out pack:
//   • by themselves: Improved Divine Smite / Radiant Strikes (Paladin 11), Divine Fury (Zealot 3, while raging), Dreadful
//     Strikes (Fey Wanderer 3), Divine Favor on 2024 rules (its cast switches it on; End and both rests switch it off);
//   • offered, one tap: Divine Strike and Blessed Strikes (Cleric), Primal Strike (Druid): the sheet can't read for sure which was picked;
//   • nothing a level too early, on the wrong attack, twice in a turn or, for "your turn" ones, on somebody else's; a crit
//     doubles the dice, not the flat part;
//   • pictures of the damage card with three extras on: strikes-<width>-<light|dark>.png in $OUT.
// Run: node tools/test/strikes.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const path = require('path');
const { check, withBrowser, openSheet, fixtureSheet, still, OUT } = require('./lib');

const FAVOR = conc => ({ name:'Divine Favor', level:1, school:'Transmutation', from:'Paladin', ab:null, prepared:true, always:false, slot:true, lu:null, ritual:false, conc, castTime:'1 bonus action', range:null, origin:'Self',
  aoe:null, duration:'1 Minute', save:null, attack:null, scale:null, dmg:[{ dice:'1d4', type:'radiant', up:[] }], heal:null, extra:[], higher:false, text:'Invented wording.' });
// a fixture with its first class made into another one
const char = (id, name, level, sub, ed, more) => fixtureSheet('paladin-barb', d => { const k = d.classes[0]; Object.assign(k, { name, level, sub, ed, features: [] }); d.classes = [k]; d.spells = []; if (more) more(d, k); }, 'strikes-' + id);

withBrowser(async browser => {
  // what a hit adds by itself, and what it offers. o: { crit, spell, unarmed, ranged, rage, turn }
  const hit = (p, o = {}) => p.evaluate(o => {
    const base = D.weapons.find(x => !x.spell && !x.ranged), w = Object.assign({}, base, { xdmg:[] }, o.unarmed ? { name:'Unarmed Strike', unarmed:true } : {}, o.ranged ? { ranged:true, a:'dex' } : {}, o.dex ? { a:'dex' } : {}, o.spell ? { name:o.spell, spell:true } : {});
    if (o.rage !== undefined) S.active = o.rage ? { rage:true } : {};
    const id = window.SHEET.character; if (o.turn) { window.SHEET.character = { id:'me' }; TR.turns = { since:1, round:o.turn[0], cur:o.turn[1], list:[{ n:'Me', t:9, c:'me' }, { n:'Goblin', t:5, c:'' }] }; } else TR.turns = null;
    startAttack(w, { mode:'norm' }); if (o.crit !== undefined) cur.t.pick = o.crit ? 20 : 10; else cur.t.pick = 10; rollDamage();
    const on = Object.fromEntries(Object.entries(cur.dmg.rid).map(([k, x]) => [k, x.vals.length + 'd' + x.die + (x.flat ? '+' + x.flat : '') + ' ' + x.type]));
    const offer = Object.fromEntries(ridersFor(w, cur, 'dmg').filter(x => !on[x.key] && !/^smite/.test(x.key)).map(x => [x.key, x.label + ' ' + x.dice + ' ' + x.type]));
    if (o.remove) toggleRider(o.remove, 'dmg');
    TR.turns = null; window.SHEET.character = id; closeRoll(); cur = null; return { on, offer };   // (cur: no late redraw of this card under the next hit, #1310)
  }, o);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), none = r => same(r, { on:{}, offer:{} });
  const all = async (id, name, level, sub, ed, more, fn) => { const p = await openSheet(browser, char(id, name, level, sub, ed, more), 390); await p.evaluate(() => { FEATURES.throwDice = false; ui.rollSpeed = 'quick'; }); await fn(p); check(id + ': no page errors', !p.errs.length, p.errs); await p.close2(); };
  let r;

  // ── Paladin 11: every melee hit ──
  for (const [ed, label] of [[2014, 'Improved Divine Smite'], [2024, 'Radiant Strikes']]) {
    await all('pal10-' + ed, 'Paladin', 10, 'Oath of Devotion', ed, null, async p => { r = await hit(p); check(ed + ' Paladin 10: nothing yet', none(r), r); });
    await all('pal11-' + ed, 'Paladin', 11, 'Oath of Devotion', ed, null, async p => {
      r = await hit(p, { turn:[1, 0] }); check(ed + ' Paladin 11: 1d8 radiant by itself', same(r.on, { radiant:'1d8 Radiant' }), r);
      r = await hit(p, { turn:[1, 0] }); check('… on the second hit of the turn too', !!r.on.radiant, r);
      r = await hit(p, { turn:[1, 1] }); check('… and on somebody else’s turn (an opportunity attack)', !!r.on.radiant, r);
      check('… called ' + label, await p.evaluate(l => ridersFor(D.weapons.find(x => !x.spell && !x.ranged), { o:{} }, 'dmg').some(x => x.label === l), label));
      r = await hit(p, { crit:true }); check('… a crit doubles it', r.on.radiant === '2d8 Radiant', r);
      r = await hit(p, { ranged:true }); check('… not on a ranged weapon', none(r), r);
      r = await hit(p, { unarmed:true }); check('… an Unarmed Strike: ' + (ed === 2014 ? 'no' : 'yes'), !!r.on.radiant === (ed !== 2014), r); });
  }

  // ── Zealot: the first hit of your turn while raging ──
  for (const ed of [2014, 2024]) await all('zealot-' + ed, 'Barbarian', 7, 'Path of the Zealot', ed, null, async p => {
    r = await hit(p, { rage:false }); check(ed + ' Zealot, no rage: nothing', none(r), r);
    r = await hit(p, { rage:true, turn:[1, 0] }); check('… raging: 1d6 + 3 by itself', r.on.fury === '1d6+3 Necrotic or radiant' && !!r.on.rage, r);
    r = await hit(p, { rage:true, turn:[1, 0] }); check('… once: not on the second hit of the turn', !r.on.fury && !!r.offer.fury, r);
    r = await hit(p, { rage:true, turn:[1, 1] }); check('… not on somebody else’s turn', !r.on.fury, r);
    r = await hit(p, { rage:true, turn:[2, 0], remove:'fury' }); check('… again on your next turn', !!r.on.fury, r);
    r = await hit(p, { rage:true, turn:[2, 0] }); check('… and free for the next hit once removed', !!r.on.fury, r);
    r = await hit(p, { rage:true, crit:true }); check('… a crit doubles the die, not the 3', r.on.fury === '2d6+3 Necrotic or radiant', r);
    r = await hit(p, { rage:true, dex:true }); check('… also with a Dexterity weapon, without the rage damage', !!r.on.fury && !r.on.rage, r);
    r = await hit(p, { rage:true, spell:'Fire Bolt' }); check('… not on a spell', none(r), r); });
  await all('berserker', 'Barbarian', 7, 'Path of the Berserker', 2024, null, async p => { r = await hit(p, { rage:true }); check('a Berserker has no Divine Fury', !r.on.fury && !r.offer.fury, r); });

  // ── Fey Wanderer: once a turn, anybody's ──
  await all('fey2', 'Ranger', 2, '', 2024, null, async p => { r = await hit(p); check('Ranger 2: no Dreadful Strikes', !r.on.dreadful && !r.offer.dreadful, r); });
  for (const [lv, d] of [[3, '1d4'], [11, '1d6']]) await all('fey' + lv, 'Ranger', lv, 'Fey Wanderer', lv === 3 ? 2014 : 2024, null, async p => {
    r = await hit(p, { turn:[1, 0] }); check('Fey Wanderer ' + lv + ': ' + d + ' psychic by itself', r.on.dreadful === d + ' Psychic', r);
    r = await hit(p, { turn:[1, 0] }); check('… once a turn, then offered (another creature)', !r.on.dreadful && !!r.offer.dreadful, r);
    r = await hit(p, { turn:[1, 1] }); check('… also on somebody else’s turn', !!r.on.dreadful, r);
    r = await hit(p, { unarmed:true }); check('… not on an Unarmed Strike', !r.on.dreadful && !r.offer.dreadful, r); });

  // ── Cleric and Druid: offered, never by itself ──
  const feat = (...n) => (d, k) => { k.features = n.map(name => ({ name, level:7, text:'', opts:[] })); };
  const cleric = (id, lv, sub, ed, more, want, o) => all(id, 'Cleric', lv, sub, ed, more, async p => { r = await hit(p, o); check(id + ': ' + (want || 'nothing'), same(r, { on:{}, offer: want ? { strike:want } : {} }), r); });
  await cleric('cleric6', 6, 'Life Domain', 2024, null, '');
  await cleric('cleric7', 7, 'Life Domain', 2024, feat('Blessed Strikes', 'Divine Strike'), 'Divine Strike 1d8 Necrotic or radiant');
  await cleric('cleric14', 14, 'Life Domain', 2024, feat('Blessed Strikes'), 'Divine Strike 2d8 Necrotic or radiant');
  await cleric('cleric-potent', 7, 'Life Domain', 2024, d => { d.classOpts = ['Potent Spellcasting']; }, '');
  await cleric('cleric-unarmed', 7, 'Life Domain', 2024, null, '', { unarmed:true });
  await cleric('tempest8', 8, 'Tempest Domain', 2014, feat('Divine Strike'), 'Divine Strike 1d8 Thunder');
  await cleric('tempest14', 14, 'Tempest Domain', 2014, feat('Divine Strike'), 'Divine Strike 2d8 Thunder');
  await cleric('light8', 8, 'Light Domain', 2014, feat('Potent Spellcasting'), '');
  await cleric('tasha14', 14, 'Life Domain', 2014, feat('Blessed Strikes', 'Divine Strike'), 'Blessed Strikes 1d8 Radiant');
  const druid = (id, lv, ed, more, want) => all(id, 'Druid', lv, 'Circle of the Land', ed, more, async p => { r = await hit(p); check(id + ': ' + (want || 'nothing'), same(r, { on:{}, offer: want ? { primal:want } : {} }), r); });
  await druid('druid6', 6, 2024, null, ''); await druid('druid7', 7, 2024, null, 'Primal Strike 1d8 Cold, fire, lightning or thunder'); await druid('druid15', 15, 2024, null, 'Primal Strike 2d8 Cold, fire, lightning or thunder');
  await druid('druid-potent', 7, 2024, d => { d.classOpts = ['Potent Spellcasting']; }, ''); await druid('druid2014', 15, 2014, null, '');

  // ── Divine Favor ──
  const act = p => p.evaluate(() => ({ on: !!S.active.favor, conc: S.conc, strip: /Divine Favor/.test((document.querySelector('[data-act="resoff"][data-k="favor"]') || { closest: () => null, textContent:'' }).textContent + [...document.querySelectorAll('.panel[data-panel="combat"]')].map(x => x.textContent).join('')) }));
  await all('favor24', 'Paladin', 5, 'Oath of Devotion', 2024, d => { d.spells = [FAVOR(false)]; }, async p => {
    r = await hit(p); check('Divine Favor 2024, not cast: nothing', none(r), r);
    await p.evaluate(() => castAt('Divine Favor', 1, 'sl1')); const card = await p.evaluate(() => { const c = [...document.querySelectorAll('#dock .roll')].find(x => /Divine Favor/.test(x.innerText)); return { dmg: !!c.querySelector('.dmgc, .nums'), t: c.innerText }; });
    check('… its cast rolls no damage and says what each hit adds', !card.dmg && /1d4/.test(card.t), card); let s = await act(p); check('… it is on, on the Combat tab too, and is no concentration', s.on && s.strip && !s.conc, s);
    r = await hit(p, { turn:[1, 0] }); r = await hit(p, { turn:[1, 0] }); check('… 1d4 radiant on every weapon hit', same(r.on, { favor:'1d4 Radiant' }), r);
    r = await hit(p, { unarmed:true }); check('… not on an Unarmed Strike', none(r), r); r = await hit(p, { spell:'Fire Bolt' }); check('… not on a spell', none(r), r);
    await p.evaluate(() => document.querySelector('[data-act="resoff"][data-k="favor"]').click()); s = await act(p); r = await hit(p); check('… End takes it off', !s.on && none(r), { s, r });
    for (const f of ['finishShortRest', 'finishLongRest']) { await p.evaluate(f => { S.active = { favor:true }; window[f] ? window[f]() : eval(f)(); }, f); s = await act(p); check('… and so does a rest: ' + f, !s.on, s); await p.evaluate(() => closeRoll()); }
    r = await p.evaluate(() => { S.active = { favor:true }; DATA.spells = []; MODS.splice(0, MODS.length, ...activeModules(DATA)); const x = ridersFor(D.weapons.find(x => !x.spell && !x.ranged), { o:{} }, 'dmg').some(x => x.key === 'favor'); S.active = {}; return x; }); check('… left on after the spell is gone: adds nothing', !r); });
  await all('favor14', 'Paladin', 5, 'Oath of Devotion', 2014, d => { d.spells = [FAVOR(true)]; }, async p => {
    await p.evaluate(() => castAt('Divine Favor', 1, 'sl1')); const s = await act(p); r = await hit(p); check('Divine Favor 2014: by concentration, one 1d4', s.conc === 'Divine Favor' && !s.on && same(r.on, { favor:'1d4 radiant' }), { s, r }); });

  // ── pictures: three extras at once, the longest names ──
  for (const [w, sch] of [[320, 'light'], [390, 'light'], [390, 'dark'], [412, 'dark'], [1280, 'light'], [1280, 'dark']]) {
    const p = await openSheet(browser, fixtureSheet('paladin-barb', d => { Object.assign(d.classes[0], { level:11, ed:2014, sub:'Oath of Devotion' }); Object.assign(d.classes[1], { level:9, ed:2014, sub:'Path of the Zealot' }); d.spells = [FAVOR(false)]; }, 'strikes-pic'), w, sch); await p.setViewportSize({ width:w, height: w === 412 ? 915 : w > 1000 ? 900 : 844 });
    await p.evaluate(() => { FEATURES.throwDice = false; ui.rollSpeed = 'quick'; S.active = { rage:true, favor:true }; startAttack(D.weapons.find(x => !x.spell && !x.ranged && x.a === 'str') || D.weapons[0], { mode:'norm' }); }); await p.waitForFunction(() => cur.t && !cur.veil && !fxBusy);
    await p.evaluate(() => rollDamage('main')); await p.waitForFunction(() => cur.dmg && !cur.veil && !fxBusy); await still(p);
    const g = await p.evaluate(() => ({ keys: Object.keys(cur.dmg.rid), side: document.documentElement.scrollWidth <= innerWidth, out: [...document.querySelectorAll('#dock .dmgl *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && (b.right > innerWidth || b.left < 0); }).length }));
    check('@' + w + ' ' + sch + ' the damage card holds them all inside the screen', ['rage', 'fury', 'radiant', 'favor'].every(k => g.keys.includes(k)) && g.side && !g.out, g);
    // #1289: a long name keeps its line (the breakdown and the list), "← Hit roll" on every screen, ✕ Remove is an outline
    const look = await p.evaluate(() => { const lines = e => { const r = document.createRange(); r.selectNodeContents(e); return Math.round(r.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)); }, rm = [...document.querySelectorAll('#dock [data-act="rider"]')].find(e => /Remove/.test(e.textContent));
      return { names: [...document.querySelectorAll('#dock .dmgl .ln.rid .lb, #dock .opt.orow .onm')].map(e => [e.textContent.trim(), lines(e)]).filter(x => x[1] > 1), back: document.querySelector('#dock [data-act="rollview"][data-v="hit"]').textContent, fill: getComputedStyle(rm).backgroundColor }; });
    check('@' + w + ' ' + sch + ' long names on one line, ← before Hit roll, a quiet ✕ Remove', !look.names.length && /^← /.test(look.back) && look.fill === 'rgba(0, 0, 0, 0)', look);
    await p.screenshot({ path: path.join(OUT, 'strikes-' + w + '-' + sch + '.png') }); await p.close2(); }
});
