// The class extras of 3 Nov (src/classes.js, src/engine/08c-class-flows.js), on the invented fixture sheets:
//   • to-hit riders: Precision Attack exactly as before (Battle Master), Sacred Weapon (+CHA, spends Channel Divinity,
//     melee only), Reckless Attack (advantage on Strength melee only, the price shown, ends on End and a short rest);
//   • Wild Magic Surge: the check after a Sorcerer spell with a slot (not a cantrip), 2024 (a 20) and 2014 (a 1),
//     the d100 shown with "look it up" (never the table), Tides of Chaos back on a surge, a 2024 cast surging by itself
//     while Tides is spent, the 2014 DM's call;
//   • Soulknife: Psychic Blades (1d6 / 1d4 psychic, Finesse and Thrown, metric ranges by edition), Psionic Energy die
//     size and count by Rogue level and edition, Psi-Bolstered Knack (spent, ↩ given back; proficient skill and tool
//     checks only), Homing Strikes on the hit step (spent, removed = given back);
//   • giving Bardic Inspiration: a use spent, the die by Bard level, rolled for the ally; D&D Beyond's counter too.
// Dice are made predictable where the rule depends on the number (Math.random pinned in the page); animations are
// skipped (reduced motion) so the checks don't wait on them. Then phone-width screenshots of every new card, light and
// dark, as xtra-*.png in $OUT.
// Run: node tools/test/class-extras.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const { check, withBrowser, openSheet, wait, shot, fixtureSheet } = require('./lib');
// a sheet with animations off (the OS's reduced-motion setting), so a flow's result is written in at once
async function openCalm(browser, sheet, width = 390, scheme = 'dark') { const p = await openSheet(browser, sheet, width, scheme); await p.emulateMedia({ reducedMotion: 'reduce' }); return p; }
// every die the page rolls on this device lands on the same face: 1 → a natural 1, 0.999 → the highest face
const pin = (p, v) => p.evaluate(v => { window.__rnd = window.__rnd || Math.random; Math.random = v == null ? window.__rnd : () => v; }, v);
const dock = p => p.evaluate(() => (document.querySelector('#dock .roll') || {}).innerText || '');
const click = (p, sel) => p.evaluate(s => { const b = document.querySelector(s); if (!b) throw new Error('no ' + s); b.click(); }, sel);
// the rider keys offered on the open hit step
const hitRiders = p => p.evaluate(() => [...document.querySelectorAll('#dock [data-act="rider"][data-kind="hit"]')].map(b => b.dataset.k));
// attack setup → a mode → the hit step, written in
async function hit(p, weapon, mode = 'norm') { await p.evaluate(() => { if (cur || checkRoll) closeRoll(); }); await p.evaluate(w => attackSetup(w), weapon); await p.waitForTimeout(150); await click(p, '#dock .atkopt.'+mode); await wait(p, 1200); }

withBrowser(async browser => {
  // ── Precision Attack: still exactly as before (Battle Master, Rogue / Fighter fixture) ─────────────────────
  let p = await openCalm(browser, 'rogue-fighter');
  await hit(p, 'Shortbow');
  const h0 = await p.evaluate(() => ({ hit: curHit(), sd: S.sd }));
  check('Precision Attack offered on the hit step', (await hitRiders(p)).includes('precision'));
  await click(p, '#dock [data-act="rider"][data-k="precision"]'); await p.waitForTimeout(300);
  const h1 = await p.evaluate(() => ({ hit: curHit(), sd: S.sd, v: cur.hrid.precision.vals, die: cur.hrid.precision.die }));
  check('Precision Attack: one superiority d8, added to the roll, one die spent', h1.v.length === 1 && h1.die === 8 && h1.hit === h0.hit + h1.v[0] && h1.sd === h0.sd + 1, { h0, h1 });
  await click(p, '#dock [data-act="rider"][data-k="precision"]'); await p.waitForTimeout(200);
  check('Precision Attack: removing it gives the die back and the roll drops back', await p.evaluate(h => S.sd === h.sd && curHit() === h.hit && !cur.hrid.precision, h0));
  check('Precision Attack: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Sacred Weapon and Reckless Attack (Devotion Paladin 5 / Berserker Barbarian 3, CHA 14) ──────────────────
  p = await openCalm(browser, 'paladin-barb');
  await click(p, '[data-act="resbtn"][data-k="cd"][data-i="0"]'); await p.waitForTimeout(200);
  check('Sacred Weapon: spends a Channel Divinity use and switches on', await p.evaluate(() => S.cd === 1 && S.active.sacred === true));
  await hit(p, 'Longsword');
  check('Sacred Weapon: +2 (CHA) on the Longsword roll, listed on the hit step', await p.evaluate(() => cur.hrid.sacred && cur.hrid.sacred.flat === 2 && curHit() === cur.t.pick + cur.w.hit + 2));
  await hit(p, 'Longbow');
  check('Sacred Weapon: not on the Longbow (melee only)', await p.evaluate(() => !cur.hrid.sacred));
  await p.evaluate(() => { closeRoll(); delete S.active.sacred; save(); paintCombat(); });
  // Reckless: offered for the Strength melee weapon, not the bow
  await p.evaluate(() => attackSetup('Longbow')); await p.waitForTimeout(150);
  check('Reckless Attack: not offered for the Longbow', !(await p.evaluate(() => !!document.querySelector('#dock [data-act="activeon"]'))));
  await p.evaluate(() => attackSetup('Longsword')); await p.waitForTimeout(150);
  check('Reckless Attack: 😤 Go reckless on the Longsword setup', await p.evaluate(() => !!document.querySelector('#dock [data-act="activeon"][data-k="reckless"]')));
  await click(p, '#dock [data-act="activeon"][data-k="reckless"]'); await p.waitForTimeout(200);
  const rk = await p.evaluate(() => ({ on: S.active.reckless, sug: !!document.querySelector('#dock .atkopt.adv.suggest'), note: (document.querySelector('#dock .condnote') || {}).innerText || '',
    bar: [...document.querySelectorAll('.activebar')].map(x => x.innerText).join(' '), btn: !!document.querySelector('#dock [data-act="activeon"]') }));
  check('Reckless Attack: on, Advantage suggested with the reason, no second button', rk.on && rk.sug && /Reckless Attack: advantage/.test(rk.note) && !rk.btn, rk);
  check('Reckless Attack: the Combat tab says attacks against you have advantage', /Reckless/.test(rk.bar) && /against you have advantage/i.test(rk.bar), rk.bar);
  await click(p, '#dock .atkopt.adv'); await wait(p, 1200);
  check('Reckless Attack: the Longsword is rolled with advantage and the hit step lists it with its price', await p.evaluate(() => cur.mode === 'adv' && cur.t.dice.length === 2 && !!cur.hrid.reckless && /against you have advantage/.test(document.querySelector('#dock').innerText)));
  await p.evaluate(() => { closeRoll(); attackSetup('Longbow'); }); await p.waitForTimeout(150);
  check('Reckless Attack: no advantage suggested for the Longbow', await p.evaluate(() => !document.querySelector('#dock .atkopt.adv.suggest') && !/Reckless/.test((document.querySelector('#dock .condnote') || {}).innerText || '')));
  await click(p, '#dock .atkopt.norm'); await wait(p, 1200);
  check('Reckless Attack: not on the Longbow’s hit step', await p.evaluate(() => !cur.hrid.reckless));
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(300);
  await click(p, '.activebar [data-act="resoff"][data-k="reckless"]'); await p.waitForTimeout(150);
  check('Reckless Attack: End ends it', await p.evaluate(() => !S.active.reckless));
  await p.evaluate(() => { S.active = Object.assign({}, S.active, { reckless: true }); save(); finishShortRest(); }); await p.waitForTimeout(300);
  check('Reckless Attack: a short rest ends it', await p.evaluate(() => !S.active.reckless));
  check('Sacred Weapon / Reckless: no page errors', !p.errs.length, p.errs); await p.close2();
  // a Barbarian 1 can't go reckless yet
  p = await openCalm(browser, fixtureSheet('paladin-barb', d => { d.classes[1].level = 1; }, 'paladin-barb1'));
  await p.evaluate(() => attackSetup('Longsword')); await p.waitForTimeout(150);
  check('Reckless Attack: not before Barbarian 2', await p.evaluate(() => !document.querySelector('#dock [data-act="activeon"]') && !D.reckless));
  await p.close2();

  // ── Wild Magic Surge (2024 Wild Magic Sorcerer 5) ──────────────────────────────────────────────────────────
  p = await openCalm(browser, 'wild-sorc');
  await p.evaluate(() => castAt('Fire Bolt', 0, '')); await p.waitForTimeout(200);
  check('Surge: no check after a cantrip', await p.evaluate(() => !CAST_OFFER && !document.querySelector('#dock [data-act="surge"]')));
  await p.evaluate(() => { closeRoll(); castAt('Shield', 1, 'sl1'); }); await p.waitForTimeout(200);
  check('Surge: the cast card of a Sorcerer spell with a slot offers the check (and stays open)', await p.evaluate(() => !!document.querySelector('#dock [data-act="surge"]') && !document.querySelector('#dock').hidden));
  await pin(p, 0.5); await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300);
  check('Surge 2024: an 11 holds (no surge, no d100)', await p.evaluate(() => surgeRoll.d20 === 11 && !surgeRoll.surged && !document.querySelector('#dock [data-act="surged100"]')) && /No surge/.test(await dock(p)));
  check('Surge: offered once per cast', await p.evaluate(() => !CAST_OFFER));
  await p.evaluate(() => { closeRoll(); castAt('Magic Missile', 1, 'sl1'); }); await p.waitForTimeout(200);
  await pin(p, 0.999); await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300);
  check('Surge 2024: a 20 surges and offers the d100', await p.evaluate(() => surgeRoll.d20 === 20 && surgeRoll.surged && !!document.querySelector('#dock [data-act="surged100"].primary')));
  await click(p, '#dock [data-act="surged100"]'); await p.waitForTimeout(300);
  const d1 = await dock(p);
  check('Surge: the d100 number and “look it up”, no table text', await p.evaluate(() => surgeRoll.d100 === 100) && /Look up 100 on the Wild Magic Surge table/.test(d1) && d1.length < 600, d1);
  await pin(p, null);
  // Tides of Chaos: spent → the next Sorcerer spell with a slot surges by itself, and Tides comes back
  await p.evaluate(() => closeRoll());
  await click(p, '[data-act="resbtn"][data-k="tides"][data-i="0"]'); await p.waitForTimeout(150);
  check('Tides of Chaos: 🌊 Use spends it', await p.evaluate(() => S.tides === 1));
  await p.evaluate(() => { closeRoll(); castAt('Chromatic Orb', 1, 'sl1'); }); await p.waitForTimeout(200);
  await click(p, '#dock .atkopt.norm'); await wait(p, 1200);
  check('Surge: a spell attack’s hit step offers the check too', await p.evaluate(() => !!document.querySelector('#dock [data-act="surge"]')));
  await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300);
  check('Surge 2024 with Tides spent: no d20, straight to the d100, Tides of Chaos back', await p.evaluate(() => surgeRoll.auto && surgeRoll.d20 == null && surgeRoll.d100 >= 1 && S.tides === 0) && /surges by itself/.test(await dock(p)) && /Tides of Chaos is back/.test(await dock(p)));
  // a ritual or free cast isn't "with a spell slot"
  await p.evaluate(() => { closeRoll(); castAt('Shield', 1, 'ritual'); }); await p.waitForTimeout(150);
  check('Surge: no check for a cast without a slot', await p.evaluate(() => !CAST_OFFER));
  check('Surge: no page errors', !p.errs.length, p.errs); await p.close2();
  // 2014 rules: a 1 surges, a 20 doesn't; with Tides spent the DM may call one
  p = await openCalm(browser, fixtureSheet('wild-sorc', d => { d.classes[0].ed = 2014; }, 'wild-sorc-2014'));
  await p.evaluate(() => castAt('Magic Missile', 1, 'sl1')); await p.waitForTimeout(150);
  await pin(p, 0.999); await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300);
  check('Surge 2014: a 20 holds', await p.evaluate(() => surgeRoll.ed === 2014 && surgeRoll.d20 === 20 && !surgeRoll.surged));
  await p.evaluate(() => { closeRoll(); castAt('Magic Missile', 1, 'sl1'); }); await p.waitForTimeout(150);
  await pin(p, 0); await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300);
  check('Surge 2014: a 1 surges', await p.evaluate(() => surgeRoll.d20 === 1 && surgeRoll.surged && !!document.querySelector('#dock [data-act="surged100"]')));
  await pin(p, 0.5);
  await p.evaluate(() => { closeRoll(); S.tides = 1; save(); castAt('Magic Missile', 1, 'sl1'); }); await p.waitForTimeout(150);
  await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300);
  check('Surge 2014 with Tides spent: still a d20 (no surge by itself), and “DM calls a surge” offered', await p.evaluate(() => !surgeRoll.auto && surgeRoll.d20 === 11 && !surgeRoll.surged && S.tides === 1 && !!document.querySelector('#dock [data-act="surged100"]')));
  await click(p, '#dock [data-act="surged100"]'); await p.waitForTimeout(300);
  check('Surge 2014: the DM’s call rolls the d100 and gives Tides of Chaos back', await p.evaluate(() => surgeRoll.dm && surgeRoll.d100 === 51 && S.tides === 0));
  await pin(p, null);
  check('Surge 2014: no page errors', !p.errs.length, p.errs); await p.close2();
  // a non-Wild-Magic Sorcerer gets no check
  p = await openCalm(browser, 'sorc-warlock-bard');
  await p.evaluate(() => castAt('Magic Missile', 1, 'sl1')); await p.waitForTimeout(150);
  check('Surge: none for a Draconic Sorcerer', await p.evaluate(() => !document.querySelector('#dock [data-act="surge"]') && !CAST_OFFER));
  // Bardic Inspiration through D&D Beyond's own counter (Bard 6 → d8)
  const bk = await p.evaluate(() => RES.find(r => r.name === 'Bardic Inspiration').key);
  const b0 = await p.evaluate(k => S[k], bk);
  await p.evaluate(() => closeRoll()); await click(p, '[data-act="resbtn"][data-k="'+bk+'"][data-i="0"]'); await p.waitForTimeout(200);
  check('Give Bardic Inspiration (D&D Beyond’s counter): a use spent, the d8 shown', await p.evaluate(([k, b]) => S[k] === b + 1 && biGive.die === 'd8', [bk, b0]) && /d8/.test(await dock(p)));
  check('Kestra: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Soulknife (2024 Rogue 9, DEX 18) ───────────────────────────────────────────────────────────────────────
  p = await openCalm(browser, 'soulknife');
  const bl = await p.evaluate(() => D.weapons.filter(w => w.psiBlade).map(w => [w.name, w.dice, w.dmgType, w.hit, w.dmgMod, w.range, w.finesse, w.mastery]));
  check('Psychic Blades: 1d6 and the 1d4 bonus-action blade, psychic, DEX, Finesse, thrown 18/36 m, Vex', JSON.stringify(bl) === JSON.stringify([
    ['Psychic Blade', '1d6', 'Psychic', 8, 4, '1.5 m · throw 18/36 m', true, 'Vex'], ['Psychic Blade (bonus action)', '1d4', 'Psychic', 8, 4, '1.5 m · throw 18/36 m', true, 'Vex']]), bl);
  check('Psychic Blades: on the Combat tab', await p.evaluate(() => [...document.querySelectorAll('[data-panel="combat"] .atk .t')].map(x => x.innerText).filter(t => /Psychic Blade/.test(t)).length === 2));
  // die size and count by level and edition (derive on edited copies of the data)
  const lv = await p.evaluate(() => [3, 5, 9, 11, 13, 17].map(l => { const c = JSON.parse(JSON.stringify(DATA)); c.classes[0].level = l; const d = derive(c); return l+':'+d.psi.max+d.psi.die; })
    .concat((() => { const c = JSON.parse(JSON.stringify(DATA)); c.classes[0].ed = 2014; const d = derive(c); return ['2014@9:'+d.psi.max+d.psi.die+' '+d.weapons.find(w => w.name === 'Psychic Blade').range+' '+d.weapons.find(w => w.name === 'Psychic Blade').mastery]; })())
    .concat((() => { const c = JSON.parse(JSON.stringify(DATA)); c.classes[0].level = 2; const d = derive(c); return ['2:'+!!d.psi+' '+d.weapons.some(w => w.psiBlade)]; })()));
  check('Psionic Energy by level (2024: 4d6 · 6d8 · 8d8 · 8d10 · 10d10 · 12d12; 2014 at 9: 2 × PB = 8d8, 18 m, no mastery; none before 3)',
    JSON.stringify(lv) === JSON.stringify(['3:4d6', '5:6d8', '9:8d8', '11:8d10', '13:10d10', '17:12d12', '2014@9:8d8 1.5 m · throw 18 m null', '2:false false']), lv);
  // Psi-Bolstered Knack on a proficient skill check
  await p.evaluate(() => { const s = D.skills.find(x => x.name === 'Stealth'); rollCheck('Stealth', s.bonus); }); await p.waitForTimeout(150);
  await click(p, '#dock .atkopt.norm'); await p.waitForTimeout(600);
  check('Knack: offered on a proficient skill check', await p.evaluate(() => !!document.querySelector('#dock [data-act="boost"][data-k="knack"]')));
  await click(p, '#dock [data-act="boost"][data-k="knack"]'); await p.waitForTimeout(300);
  const kn = await p.evaluate(() => ({ psi: S.psi, b: (checkRoll.boosts || []).find(x => x.k === 'knack'), back: !!document.querySelector('#dock [data-act="knackback"]') }));
  check('Knack: a d8 rolled onto the check, one die spent, ↩ Still failed offered', kn.psi === 1 && kn.b && kn.b.s === 8 && kn.b.v >= 1 && kn.b.v <= 8 && kn.back, kn);
  await click(p, '#dock [data-act="knackback"]'); await p.waitForTimeout(200);
  check('Knack: ↩ Still failed gives the die back, once', await p.evaluate(() => S.psi === 0 && checkRoll.boosts.find(x => x.k === 'knack').back && !document.querySelector('#dock [data-act="knackback"]') && !document.querySelector('#dock [data-act="boost"][data-k="knack"]')));
  await p.evaluate(() => { closeRoll(); rollCheckMode("Thieves' Tools", 7, 'norm'); }); await p.waitForTimeout(600);
  check('Knack: offered on a proficient tool check', await p.evaluate(() => !!document.querySelector('#dock [data-act="boost"][data-k="knack"]')));
  for (const [label, why] of [['Athletics', 'a skill without proficiency'], ['Dexterity save', 'a save'], ['Dexterity check', 'a plain ability check'], ['Initiative', 'initiative']]) {
    await p.evaluate(l => { closeRoll(); rollCheckMode(l, 3, 'norm'); }, label); await p.waitForTimeout(600);
    check('Knack: not on '+why, await p.evaluate(() => !document.querySelector('#dock [data-act="boost"][data-k="knack"]')));
  }
  // Homing Strikes on a Psychic Blade's hit step (Rogue 9)
  await hit(p, 'Psychic Blade');
  check('Homing Strikes: offered for a Psychic Blade', (await hitRiders(p)).includes('homing'));
  const hm0 = await p.evaluate(() => curHit());
  await click(p, '#dock [data-act="rider"][data-k="homing"]'); await p.waitForTimeout(300);
  check('Homing Strikes: a d8 added to the roll, one die spent', await p.evaluate(h => S.psi === 1 && cur.hrid.homing.die === 8 && curHit() === h + cur.hrid.homing.vals[0], hm0));
  await click(p, '#dock [data-act="rider"][data-k="homing"]'); await p.waitForTimeout(200);
  check('Homing Strikes: removed (still a miss) → the die comes back', await p.evaluate(() => S.psi === 0 && !cur.hrid.homing));
  await click(p, '#dock [data-act="rolldmg"]'); await wait(p, 1200);
  check('Psychic Blade: psychic damage, Sneak Attack can ride it (finesse)', await p.evaluate(() => cur.w.dmgType === 'Psychic' && !!document.querySelector('#dock [data-act="rider"][data-k="sneak"]')));
  await hit(p, 'Dagger');
  check('Homing Strikes: not on the Dagger', !(await hitRiders(p)).includes('homing'));
  check('Soulknife: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Giving Bardic Inspiration (Lore Bard 10, CHA 18, the module's own counter) ─────────────────────────────
  p = await openCalm(browser, 'bard-lore');
  const dies = await p.evaluate(() => [1, 4, 5, 9, 10, 14, 15, 20].map(l => { const c = JSON.parse(JSON.stringify(DATA)); c.classes[0].level = l; return l+':'+derive(c).biDie; }));
  check('Bardic Inspiration die by Bard level: d6, d8 at 5, d10 at 10, d12 at 15', JSON.stringify(dies) === JSON.stringify(['1:d6', '4:d6', '5:d8', '9:d8', '10:d10', '14:d10', '15:d12', '20:d12']), dies);
  check('Bardic Inspiration: 4 uses (CHA), d10, back on a short rest from Bard 5', await p.evaluate(() => { const r = resBy('bi'); return r.max === 4 && r.die === 'd10' && r.short === 'all'; }));
  await click(p, '[data-act="resbtn"][data-k="bi"][data-i="0"]'); await p.waitForTimeout(200);
  check('Inspire: a use spent and the d10 shown with what’s left', await p.evaluate(() => S.bi === 1 && biGive.die === 'd10') && /d10/.test(await dock(p)) && /3 more to give/.test(await dock(p)));
  await pin(p, 0.999); await click(p, '#dock [data-act="biroll"]'); await p.waitForTimeout(300); await pin(p, null);
  check('Inspire: 🎲 Roll it for them rolls the d10 (once), no second use spent', await p.evaluate(() => biGive.v === 10 && S.bi === 1 && !document.querySelector('#dock [data-act="biroll"]')));
  await p.evaluate(() => { closeRoll(); S.bi = 4; save(); paintRes(); });
  check('Inspire: greyed out with no uses left', await p.evaluate(() => document.querySelector('[data-act="resbtn"][data-k="bi"][data-i="0"]').disabled));
  check('Bard: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Screenshots: every new card at phone width, light and dark ──────────────────────────────────────────────
  for (const scheme of ['light', 'dark']) {
    const s = '-'+scheme;
    p = await openCalm(browser, 'paladin-barb', 390, scheme);
    await p.evaluate(() => attackSetup('Longsword')); await p.waitForTimeout(250); await shot(p, 'xtra-reckless-setup'+s);
    await click(p, '#dock [data-act="activeon"]'); await p.waitForTimeout(250); await shot(p, 'xtra-reckless-on'+s);
    await click(p, '#dock .atkopt.adv'); await wait(p, 1200); await shot(p, 'xtra-reckless-hit'+s);
    await p.evaluate(() => { closeRoll(); document.querySelector('.activebar').scrollIntoView({ block: 'start' }); }); await p.waitForTimeout(400); await shot(p, 'xtra-reckless-bar'+s);
    await click(p, '[data-act="resbtn"][data-k="cd"][data-i="0"]'); await p.evaluate(() => closeRoll());
    await hit(p, 'Longsword'); await shot(p, 'xtra-sacred-hit'+s); await p.close2();
    p = await openCalm(browser, 'wild-sorc', 390, scheme);
    await p.evaluate(() => castAt('Magic Missile', 1, 'sl1')); await p.waitForTimeout(300); await shot(p, 'xtra-surge-offer'+s);
    await pin(p, 0.999); await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300); await shot(p, 'xtra-surge-d20'+s);
    await pin(p, 0.46); await click(p, '#dock [data-act="surged100"]'); await p.waitForTimeout(300); await shot(p, 'xtra-surge-d100'+s);
    await p.evaluate(() => { closeRoll(); [...document.querySelectorAll('#res .resrow')].find(x => /Tides of Chaos/.test(x.innerText)).scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(400); await shot(p, 'xtra-tides'+s); await p.close2();
    p = await openCalm(browser, 'soulknife', 390, scheme);
    await p.evaluate(() => [...document.querySelectorAll('[data-panel="combat"] .atkdrag')].find(x => /Psychic Blade/.test(x.innerText)).scrollIntoView({ block: 'center' })); await p.waitForTimeout(400); await shot(p, 'xtra-blades'+s);
    await p.evaluate(() => rollCheckMode('Stealth', 10, 'norm')); await p.waitForTimeout(600); await shot(p, 'xtra-knack-offer'+s);
    await click(p, '#dock [data-act="boost"][data-k="knack"]'); await p.waitForTimeout(300); await shot(p, 'xtra-knack-on'+s);
    await hit(p, 'Psychic Blade'); await click(p, '#dock [data-act="rider"][data-k="homing"]'); await p.waitForTimeout(300); await shot(p, 'xtra-homing'+s); await p.close2();
    p = await openCalm(browser, 'bard-lore', 390, scheme);
    await click(p, '[data-act="resbtn"][data-k="bi"][data-i="0"]'); await p.waitForTimeout(300); await shot(p, 'xtra-bi-given'+s);
    await click(p, '#dock [data-act="biroll"]'); await p.waitForTimeout(300); await shot(p, 'xtra-bi-rolled'+s);
    check('screenshots ('+scheme+'): no page errors', !p.errs.length, p.errs); await p.close2();
  }
});
