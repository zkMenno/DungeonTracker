// The class extras of 3 Nov (src/classes.js, src/engine/08c-class-flows.js), on the invented fixture sheets:
//   • to-hit riders: Precision Attack exactly as before (Battle Master; its die spent once, also after Roll again; not
//     offered with none left), none of them for a character without the feature (a state left on adds nothing), Sacred Weapon (+CHA, spends Channel Divinity,
//     melee only), Reckless Attack (advantage on Strength melee only, the price shown, ends on End and a short rest);
//   • Wild Magic Surge: the check after a Sorcerer spell with a slot (not a cantrip), 2024 (a 20) and 2014 (a 1),
//     the d100 shown with "look it up" (never the table), Tides of Chaos back on a surge, a 2024 cast surging by itself
//     while Tides is spent, the 2014 DM's call; a surge check any time from the Tides of Chaos tracker; the player's own
//     table rows (read from their D&D Beyond feature text by compact(): invented placeholder rows here, never the
//     book's) and Controlled Chaos; "I rolled it myself" (typed-in dice, valid and invalid); none of it for a plain
//     Sorcerer;
//   • Path of Wild Magic Barbarian (2014): Wild Surge offered on the rage card and from the Rage tracker, the d8 with
//     "look it up" or the player's own row, the save DC, Unstable Backlash (10), Controlled Surge (14, doubles),
//     Magic Awareness and Bolstering Magic from D&D Beyond's counters; none of it for a plain Barbarian;
//   • Soulknife: Psychic Blades (1d6 / 1d4 psychic, Finesse and Thrown, metric ranges by edition), Psionic Energy die
//     size and count by Rogue level and edition, Psi-Bolstered Knack (spent, ↩ given back; proficient skill and tool
//     checks only), Homing Strikes on the hit step (spent, removed = given back);
//   • giving Bardic Inspiration: a use spent, the die by Bard level, rolled for the ally; D&D Beyond's counter too;
//   • the combos for these (9 Nov): Rage recklessly only from Barbarian 2 (+ Wild Surge step), Soulknife's two blades,
//     the Bard's Inspire + a cantrip;
//   • the Traits tab's "tracking is coming" note: none for a Swashbuckler (Master Duelist counted at Rogue 17), still
//     there for a subclass the sheet doesn't cover.
// Dice are made predictable where the rule depends on the number (Math.random pinned in the page); animations are
// skipped (reduced motion) so the checks don't wait on them. Then phone-width screenshots of every new card, light and
// dark, as xtra-*.png in $OUT.
// Run: node tools/test/class-extras.js (after node tools/build.js), or as part of bash tools/test.sh sheets.
const { check, withBrowser, openSheet, wait, shot, fixtureSheet, offlineExternal, SHEETS, url } = require('./lib');
// a sheet with animations off (the OS's reduced-motion setting), so a flow's result is written in at once
async function openCalm(browser, sheet, width = 390, scheme = 'dark') { const p = await openSheet(browser, sheet, width, scheme); await p.emulateMedia({ reducedMotion: 'reduce' }); return p; }
// every die the page rolls on this device lands on the same face: 1 → a natural 1, 0.999 → the highest face
const pin = (p, v) => p.evaluate(v => { window.__rnd = window.__rnd || Math.random; Math.random = v == null ? window.__rnd : () => v; }, v);
const dock = p => p.evaluate(() => (document.querySelector('#dock .roll') || {}).innerText || '');
const click = (p, sel) => p.evaluate(s => { const b = document.querySelector(s); if (!b) throw new Error('no ' + s); b.click(); }, sel);
// the rider keys offered on the open hit step
const hitRiders = p => p.evaluate(() => [...document.querySelectorAll('#dock [data-act="rider"][data-kind="hit"]')].map(b => b.dataset.k));
// types numbers into the open "My own dice" entry (§6c) and presses Enter
async function typeOwn(p, vals) { const ins = await p.$$('.ownask input'); for (let i = 0; i < vals.length; i++) await ins[i].fill(String(vals[i])); await ins[0].press('Enter'); await p.waitForTimeout(250); }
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
  // the die is spent once (#23): Precision on, then "Roll again with advantage" spends no second die and counts it once
  await click(p, '#dock [data-act="rider"][data-k="precision"]'); await p.waitForTimeout(300);
  const pa = await p.evaluate(() => ({ sd: S.sd, die: cur.hrid.precision.vals[0] }));
  await click(p, '#dock [data-act="atkagain"][data-m="adv"]'); await wait(p, 1200);
  const pb = await p.evaluate(() => ({ sd: S.sd, mode: cur.mode, n: cur.hrid.precision.vals.length,
    ok: curHit() === cur.t.pick + cur.w.hit + cur.hrid.precision.vals[0] + (cur.exh || 0) }));
  check('Precision Attack: one die spent; Roll again with advantage spends no second one and adds the die once', pa.sd === h0.sd + 1 && pb.sd === pa.sd && pb.mode === 'adv' && pb.n === 1 && pb.ok, { h0, pa, pb });
  await p.evaluate(() => closeRoll()); await p.waitForTimeout(200);
  check('Precision Attack: closing the card keeps the one die spent', await p.evaluate(s => S.sd === s, pa.sd));
  // no superiority dice left: Precision isn't offered
  await p.evaluate(() => { S.sd = D.superiorityDice.max; save(); });
  await hit(p, 'Shortbow');
  check('Precision Attack: not offered with no superiority dice left', !(await hitRiders(p)).includes('precision'));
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
  check('Reckless Attack: not offered for the Longbow (a plain Advantage card)', await p.evaluate(() => !document.querySelector('#dock [data-reck]') && /Advantage/.test(document.querySelector('#dock .atkopt.adv').innerText)));
  await p.evaluate(() => attackSetup('Longsword')); await p.waitForTimeout(150);
  // Menno, 8 Nov: for a Barbarian 2+ the Advantage card itself is 💢 Go reckless, with the rule on hover and as a term
  const rk0 = await p.evaluate(() => { const b = document.querySelector('#dock .atkopt.adv'); return { reck: b && b.dataset.reck, txt: b && b.innerText, title: b && b.title,
    term: !!document.querySelector('#dock .atkwhen [data-term="Reckless Attack"]'), row: !!document.querySelector('#dock [data-act="activeon"]'), gl: !!G['Reckless Attack'] }; });
  check('Reckless Attack: the Longsword question shows 💢 Go reckless instead of Advantage, the rule on hover and as a tappable term, no separate row', rk0.reck === '1' && /Go reckless/.test(rk0.txt) && /attacks against you have advantage/.test(rk0.title) && rk0.term && rk0.gl && !rk0.row, rk0);
  await click(p, '#dock .atkopt.adv'); await wait(p, 1200);
  const rk = await p.evaluate(() => ({ on: S.active.reckless, bar: [...document.querySelectorAll('.activebar')].map(x => x.innerText).join(' ') }));
  check('Reckless Attack: Go reckless switches it on for the turn', rk.on, rk);
  check('Reckless Attack: the Combat tab says attacks against you have advantage', /Reckless/.test(rk.bar) && /against you have advantage/i.test(rk.bar), rk.bar);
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
  // no state of minutes outlasts a short rest (#1288); Wild Shape can, and a 2014 Frenzy costs its exhaustion, once
  const rest = (on, f14) => p.evaluate(({ on, f14 }) => { closeRoll(); const was = D.frenzy14; if (f14) D.frenzy14 = true; S.exh = 0; S.active = on; save(); paintCombat(); const shown = document.querySelectorAll('.activebar').length; finishShortRest(); D.frenzy14 = was; return { on: S.active, exh: S.exh, shown, bar: document.querySelectorAll('.activebar').length }; }, { on, f14 });
  let sr = await rest({ rage:true, sacred:true, giant:true, large:true }); check('a short rest ends Rage, Sacred Weapon, Giant’s Might and Large Form', !Object.keys(sr.on).length && !sr.exh && sr.shown > 0 && !sr.bar, sr);
  sr = await rest({ rage:true, wild:true }); check('… Wild Shape lasts hours: it stays', JSON.stringify(sr.on) === '{"wild":true}', sr);
  sr = await rest({ rage:true, frenzy:true }, true); check('… a 2014 Frenzy ends with it: one level of exhaustion', !Object.keys(sr.on).length && sr.exh === 1, sr);
  await p.waitForFunction(() => /Frenzy is over: one level/.test(document.querySelector('#dock').innerText) && !fxBusy); check('… and the rest’s summary says so', true);
  await p.waitForFunction(() => { const r = document.querySelector('#dock .roll'); return r && !r.getAnimations().some(a => a.playState === 'running'); });   // (not still(): it waits for the 5 s bar, and then the card is gone)
  if (process.env.OUT) await p.screenshot({ path: require('path').join(process.env.OUT, 'rest-frenzy.png') });
  sr = await rest({}); check('… with nothing on, nothing changes', !Object.keys(sr.on).length && !sr.exh, sr);
  // Divine Favor adds to weapon hits only: no combo with a spell, on either edition; another bonus action spell still makes one
  const cb = await p.evaluate(() => { const all = DATA.spells, bolt = { name:'Fire Bolt', level:0, castTime:'1 action', attack:5, dmg:[{ dice:'1d10', type:'fire', up:[] }], prepared:true, extra:[] };
    const titles = (name, conc) => { DATA.spells = [bolt, { name, level:1, castTime:'1 bonus action', conc, dmg:[{ dice:'1d4', type:'radiant', up:[] }], prepared:true, extra:[] }]; AUTO_COMBOS = null; return autoCombos().map(c => c.title).filter(t => t.includes(name)).length; };
    const r = [titles('Divine Favor', false), titles('Divine Favor', true), titles('Invented Spark', false)]; DATA.spells = all; AUTO_COMBOS = null; return r; });
  check('no combo of Divine Favor and a cantrip', cb[0] === 0 && cb[1] === 0 && cb[2] === 1, cb);
  check('Sacred Weapon / Reckless: no page errors', !p.errs.length, p.errs); await p.close2();
  // a Barbarian 1 can't go reckless yet
  p = await openCalm(browser, fixtureSheet('paladin-barb', d => { d.classes[1].level = 1; }, 'paladin-barb1'));
  await p.evaluate(() => attackSetup('Longsword')); await p.waitForTimeout(150);
  check('Reckless Attack: not before Barbarian 2', await p.evaluate(() => !document.querySelector('#dock [data-reck]') && !D.reckless));
  // the Rage combo follows: no "recklessly", no advantage before Barbarian 2 (Menno's go for class-extra combos, 9 Nov)
  check('Rage combo before Barbarian 2: normal rolls, no "recklessly"', await p.evaluate(() => { const c = combos().find(x => x.id === 'auto-rage');
    return !!c && c.mode === 'norm' && c.roll.every(r => r.mode === 'norm') && !/reckless/i.test(JSON.stringify(c.steps)) && /From Barbarian 2/.test(c.when); }));
  await p.close2();

  // ── To-hit riders without their feature (#23, 11 Nov): nothing changes for a character that hasn't got it ───────
  // A Paladin of another oath with Barbarian 1, both states left on (as after a re-sync that changed the subclass or
  // lost a level), and a Cleric / Wizard with a Mace: Attack rolls normal at once, d20 + weapon only, nothing to add.
  for (const [sheet, wpn, who] of [[fixtureSheet('paladin-barb', d => { d.classes[0].sub = 'Oath of Vengeance'; d.classes[1].level = 1; }, 'paladin-vengeance'), 'Longsword', 'Vengeance Paladin / Barbarian 1'],
                                   ['cleric-wizard', 'Mace', 'Cleric / Wizard']]) {
    p = await openCalm(browser, sheet);
    await p.evaluate(() => { S.active = Object.assign({}, S.active, { sacred: true, reckless: true }); save(); });
    await p.evaluate(w => { if (cur || checkRoll) closeRoll(); attackGo(w); }, wpn); await wait(p, 1200);
    const r = await p.evaluate(() => ({ step: !!document.querySelector('#dock .atkopt'), mode: cur && cur.mode, keys: cur ? Object.keys(cur.hrid) : null,
      opts: document.querySelectorAll('#dock [data-act="rider"][data-kind="hit"]').length, ok: !!cur && curHit() === cur.t.pick + cur.w.hit + (cur.exh || 0) }));
    check('No to-hit riders for a '+who+': a normal roll at once, d20 + weapon, nothing to add', !r.step && r.mode === 'norm' && r.keys && !r.keys.length && !r.opts && r.ok, r);
    check('No to-hit riders for a '+who+': no page errors', !p.errs.length, p.errs); await p.close2();
  }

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
  await wait(p, 1200);   // (a spell attack rolls at once since 8 Nov, §8 attackGo)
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

  // ── The Traits tab's "tracking for them is coming" note (§11 supportNote; Menno, 8 Nov) ──────────────────────
  // It shows for a class with no module and for a subclass its class's module doesn't list (subs). A Swashbuckler has
  // nothing of its own to count until Master Duelist (Rogue 17), which D&D Beyond lists as a limited-use action and the
  // automatic counters count: no note. A subclass the sheet doesn't cover (Assassin; Arcane Trickster is covered since #198) still gets it.
  { const sw = d => { const r = d.classes.find(k => k.name === 'Rogue'); r.sub = 'Swashbuckler'; r.level = 17;
      d.actions.push({ src: 'class', name: 'Master Duelist', max: 1, used: 0, reset: 1, act: 8, statUses: null, pbUses: false, pbOp: null,
        text: 'If you miss with an attack roll, you can roll it again with Advantage. Once you do so, you can’t use this feature again until you finish a Short or Long Rest.' }); };
    const q = await openCalm(browser, fixtureSheet('rogue-fighter', sw, 'swash-17'));
    const r = await q.evaluate(() => { const md = RES.find(x => x.name === 'Master Duelist'); const note = supportNote();
      const k = DATA.classes.find(c => c.name === 'Rogue'); k.sub = 'Assassin'; const at = supportNote(); k.sub = 'Swashbuckler';
      return { note, at, md: md && { max: md.max, short: md.short, emoji: md.emoji } }; });
    check('Traits: no "tracking is coming" note for a Swashbuckler (nothing of its own to count but Master Duelist)', r.note === '', r.note);
    check('Swashbuckler 17: Master Duelist is counted (1 use, all back on a short rest, 🤺)', !!r.md && r.md.max === 1 && r.md.short === 'all' && r.md.emoji === '🤺', r.md);
    check('Traits: a subclass the sheet doesn\'t cover (Assassin) still gets the note', /Assassin \(Rogue\)/.test(r.at), r.at);
    check('Swashbuckler sheet: no page errors', !q.errs.length, q.errs); await q.close2(); }

  // ── Soulknife (2024 Rogue 9, DEX 18) ───────────────────────────────────────────────────────────────────────
  p = await openCalm(browser, 'soulknife');
  const bl = await p.evaluate(() => D.weapons.filter(w => w.psiBlade).map(w => [w.name, w.dice, w.dmgType, w.hit, w.dmgMod, w.range, w.finesse, w.mastery]));
  check('Psychic Blades: 1d6 and the 1d4 bonus-action blade, psychic, DEX, Finesse, thrown 18/36 m, Vex', JSON.stringify(bl) === JSON.stringify([
    ['Psychic Blade', '1d6', 'Psychic', 8, 4, '1.5 m, thrown 18/36 m', true, 'Vex'], ['Psychic Blade (bonus action)', '1d4', 'Psychic', 8, 4, '1.5 m, thrown 18/36 m', true, 'Vex']]), bl);
  check('Psychic Blades: on the Combat tab', await p.evaluate(() => [...document.querySelectorAll('[data-panel="combat"] .atk .t')].map(x => x.innerText).filter(t => /Psychic Blade/.test(t)).length === 2));
  // die size and count by level and edition (derive on edited copies of the data)
  const lv = await p.evaluate(() => [3, 5, 9, 11, 13, 17].map(l => { const c = JSON.parse(JSON.stringify(DATA)); c.classes[0].level = l; const d = derive(c); return l+':'+d.psi.max+d.psi.die; })
    .concat((() => { const c = JSON.parse(JSON.stringify(DATA)); c.classes[0].ed = 2014; const d = derive(c); return ['2014@9:'+d.psi.max+d.psi.die+' '+d.weapons.find(w => w.name === 'Psychic Blade').range+' '+d.weapons.find(w => w.name === 'Psychic Blade').mastery]; })())
    .concat((() => { const c = JSON.parse(JSON.stringify(DATA)); c.classes[0].level = 2; const d = derive(c); return ['2:'+!!d.psi+' '+d.weapons.some(w => w.psiBlade)]; })()));
  check('Psionic Energy by level (2024: 4d6 · 6d8 · 8d8 · 8d10 · 10d10 · 12d12; 2014 at 9: 2 × PB = 8d8, 18 m, no mastery; none before 3)',
    JSON.stringify(lv) === JSON.stringify(['3:4d6', '5:6d8', '9:8d8', '11:8d10', '13:10d10', '17:12d12', '2014@9:8d8 1.5 m, thrown 18 m null', '2:false false']), lv);
  // Psi-Bolstered Knack on a proficient skill check
  await p.evaluate(() => { const s = D.skills.find(x => x.name === 'Stealth'); rollCheck('Stealth', s.bonus); }); await p.waitForTimeout(750);   // (rolls at once since #51)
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

  // ── Class-extra combos (Menno's go, 9 Nov): Rage recklessly from Barbarian 2 (+ the Wild Surge step on a Path of
  // Wild Magic), Soulknife's two blades (1d6 then 1d4, both rolled), the Bard's Inspire + a cantrip (its button opens
  // the give flow) ──
  p = await openCalm(browser, 'paladin-barb');
  check('Rage combo from Barbarian 2: advantage, "recklessly", no Wild Surge step', await p.evaluate(() => { const c = combos().find(x => x.id === 'auto-rage');
    return !!c && c.mode === 'adv' && /recklessly/.test(JSON.stringify(c.steps)) && !/Wild Surge/.test(JSON.stringify(c.steps)); }));
  await p.close2();
  p = await openCalm(browser, 'wild-barb');
  check('Rage combo, Path of Wild Magic: the Wild Surge step', await p.evaluate(() => { const c = combos().find(x => x.id === 'auto-rage');
    return !!c && c.steps.some(st => st[0] === 'F' && /Wild Surge: starting the rage rolls a d8/.test(st[1])); }));
  await p.close2();
  p = await openCalm(browser, 'soulknife');
  check('Soulknife combo: two blades, 1d6 then 1d4, Sneak Attack step', await p.evaluate(() => { const c = combos().find(x => x.id === 'auto-blades');
    return !!c && c.roll.length === 2 && c.roll[0].w.dice === '1d6' && c.roll[1].w.dice === '1d4' && c.roll.every(r => r.w.psiBlade)
      && c.steps.some(st => st[0] === 'F' && new RegExp('Sneak Attack on one hit: \\+' + D.sneakDice + 'd6').test(st[1])) && /^1d6[+-]\d+ \+ 1d4[+-]\d+$/.test(c.formula); }));
  await p.evaluate(() => { document.querySelector('[data-tab="combos"]').click(); }); await p.waitForTimeout(200);
  await p.evaluate(() => rollCombo('auto-blades')); await p.waitForTimeout(300);
  check('Soulknife combo: 🎲 Roll starts with the 1d6 Psychic Blade, the 1d4 blade queued next', await p.evaluate(() => !!cur && cur.w.psiBlade && cur.w.dice === '1d6'
    && (cur.o.queue || []).length === 1 && cur.o.queue[0].w.dice === '1d4' && !document.querySelector('#dock').hidden));
  check('Soulknife combo: no page errors', !p.errs.length, p.errs); await p.close2();
  p = await openCalm(browser, 'bard-lore');
  check('Bard combo: Inspire, then a cantrip, with the 🎵 Inspire and Cast buttons', await p.evaluate(() => { const c = combos().find(x => x.id === 'auto-inspire');
    return !!c && /^Inspire, then /.test(c.title) && /data-act="resbtn"/.test(c.steps[0][2] || '') && new RegExp('Bardic Inspiration \\(' + D.biDie + '\\)').test(c.steps[0][1]) && /data-act="cast"/.test(c.steps[1][2] || ''); }));
  await p.evaluate(() => { document.querySelector('[data-tab="combos"]').click(); }); await p.waitForTimeout(200);
  const biBefore = await p.evaluate(() => { const r = RES.find(x => (x.buttons||[]).some(b => b.flow === 'giveBI')); return S[r.key]; });
  await click(p, '[data-panel="combos"] [data-act="resbtn"]'); await p.waitForTimeout(300);
  check('Bard combo: 🎵 Inspire spends a use and opens the give flow', await p.evaluate(b => { const r = RES.find(x => (x.buttons||[]).some(bb => bb.flow === 'giveBI')); return S[r.key] === b + 1 && /Bardic Inspiration/.test((document.querySelector('#dock') || document.body).innerText); }, biBefore));
  check('Bard combo: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Wild Magic: only for characters that have it ───────────────────────────────────────────────────────────
  // a plain Barbarian (Berserker) and a plain Sorcerer (Draconic) see none of it: no Wild Surge, no surge check, no
  // Tides of Chaos, no Wild Magic texts on the rage card or the Raging strip
  p = await openCalm(browser, 'paladin-barb');
  await click(p, '[data-act="reson"][data-k="rage"]'); await p.waitForTimeout(200);
  check('Plain Barbarian: no Wild Surge on the rage card, the Rage tracker or the Raging strip', await p.evaluate(() => !D.wildBarb && !document.querySelector('[data-act="wildsurge"], [data-act="wildready"]')
    && !/Wild Surge|Wild Magic/.test(document.body.innerText) && !RES.find(r => r.key === 'rage').buttons));
  check('Plain Barbarian: no page errors', !p.errs.length, p.errs); await p.close2();
  p = await openCalm(browser, 'sorc-warlock-bard');
  check('Plain Sorcerer: no Tides of Chaos, no surge check anywhere', await p.evaluate(() => !D.wildMagic && !D.surge && !resBy('tides') && !/Surge check|Tides of Chaos/.test(document.querySelector('#res').innerText)));
  check('Plain Sorcerer: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Surge table rows from the owner's own D&D Beyond sheet (surgeTablesOf: invented placeholder rows) ─────────
  // Read from D&D Beyond's answer on the owner's sync, kept on the owner's device only: never in the synced data.
  p = await openCalm(browser, 'wild-sorc');
  const pad = n => String(n).padStart(2, '0');
  const parsed = await p.evaluate(html => {
    const raw = { data: { id: 1, name: 'Test', classes: [{ id: 1, level: 5, isStartingClass: true, definition: { name: 'Sorcerer', hitDice: 6, sources: [] },
      subclassDefinition: { name: 'Wild Magic' }, classFeatures: [{ definition: { id: 7, name: 'Wild Magic Surge', requiredLevel: 1, description: html, sourcePageNumber: 321 } }] }] } };
    const t = surgeTablesOf(raw).sorc, data = JSON.stringify(compact(raw));
    // a homebrew description far past the limit, and one with hundreds of rows: skipped / capped, and quick
    const t0 = performance.now(), huge = surgeRows('<table>' + '<tr><td>1</td><td>' + 'x'.repeat(60000) + '</td></tr><tr><td>2</td><td>y</td></tr></table>', 100);
    const many = surgeRows('<table>' + Array.from({ length: 400 }, (_, i) => '<tr><td>' + (i % 100 + 1) + '</td><td>Test effect ' + i + '</td></tr>').join('') + '</table>', 100), ms = performance.now() - t0;
    return { n: t && t.rows.length, first: t && t.rows[0], last: t && t.rows[t.rows.length - 1], page: t && t.page,
      inData: /Test effect|"table"/.test(data), intro: /Invented intro text/.test(data), huge, many: many && many.length, ms,
      multi: surgeRows('<table><tr><td>1</td><td><p>Test line one.</p><p>Test line two.</p></td></tr><tr><td>2</td><td>Test effect two</td></tr></table><p>Prose after the table.</p>', 8),
      plain: surgeRows('<p>Intro line.</p><p>1-2 Test effect plain one</p><p>03–04 Test effect plain two</p><p>05-06 Test effect plain three</p>', 100), none: surgeRows('<p>No table here. Roll 1 die.</p>', 100),
      d8: surgeRows('<table><tr><th>d8</th><th>Effect</th></tr><tr><td>1</td><td>Test effect one</td></tr><tr><td>9</td><td>Test effect nine</td></tr><tr><td>8</td><td>Test effect eight</td></tr></table>', 8),
      // the table as a feature of its own, beside the feature without one
      own: surgeTablesOf({ classes: [{ level: 3, definition: { name: 'Barbarian' }, classFeatures: [{ definition: { name: 'Wild Surge', requiredLevel: 3, description: '<p>Wild Surge.</p>' } },
        { definition: { name: 'Wild Magic Table', requiredLevel: 3, description: '<table><tr><td>1</td><td>Test effect A</td></tr><tr><td>2</td><td>Test effect B</td></tr></table>', sourcePageNumber: 12 } }] }] }).barb,
      // stored data is checked again: bad rows dropped, a page that isn't a number dropped
      clean: surgeClean({ rows: [{ lo: 1, hi: 2, t: 'ok' }, { lo: '<b>', hi: 3, t: 'x' }, { lo: 4, hi: 3, t: 'x' }, { lo: 5, hi: 9, t: 'x' }, { lo: 6, hi: 6, t: 7 }], page: '<img>' }, 8) };
  }, '<p>Invented intro text.</p><table><thead><tr><th>d100</th><th>Effect</th></tr></thead><tbody>'
    + Array.from({ length: 50 }, (_, i) => '<tr><td>' + pad(2 * i + 1) + '&ndash;' + (i === 49 ? '00' : pad(2 * i + 2)) + '</td><td>Test effect ' + pad(2 * i + 1) + '–' + pad(2 * i + 2) + ', a longer invented placeholder sentence so the table runs past the cut.</td></tr>').join('') + '</tbody></table>');
  check('Surge table: all 50 rows read from a long description, 00 = 100, the page kept', parsed.n === 50 && parsed.first.lo === 1 && parsed.first.hi === 2
    && /^Test effect 01–02/.test(parsed.first.t) && parsed.last.lo === 99 && parsed.last.hi === 100 && parsed.page === 321, parsed);
  check('Surge table: never in the synced data (compact() keeps no table and no row text, the feature’s other text stays)', !parsed.inData && parsed.intro);
  check('Surge table: a 60 KB description is skipped, 400 rows are capped at 100, both quick', parsed.huge === null && parsed.many === 100 && parsed.ms < 500, { huge: parsed.huge, many: parsed.many, ms: parsed.ms });
  check('Surge table: a cell over two paragraphs is one row, prose after the table isn’t part of it',
    JSON.stringify(parsed.multi) === JSON.stringify([{ lo: 1, hi: 1, t: 'Test line one. Test line two.' }, { lo: 2, hi: 2, t: 'Test effect two' }]), parsed.multi);
  check('Surge table: without a table, lines with a two-digit range are read; no table → null; a d8 table drops a 9 and the header',
    JSON.stringify(parsed.plain) === JSON.stringify([{ lo: 3, hi: 4, t: 'Test effect plain two' }, { lo: 5, hi: 6, t: 'Test effect plain three' }]) && parsed.none === null
    && JSON.stringify(parsed.d8.map(r => r.lo)) === '[1,8]', parsed);
  check('Surge table: a table listed as a feature of its own is read', parsed.own && parsed.own.rows.length === 2 && parsed.own.page === 12, parsed.own);
  check('Surge table: stored rows are checked again (bad numbers, text and page dropped)', JSON.stringify(parsed.clean) === JSON.stringify({ rows: [{ lo: 1, hi: 2, t: 'ok' }], page: null }), parsed.clean);
  // the owner's device: before any sync a tip, after a sync the row
  await p.evaluate(() => castAt('Magic Missile', 1, 'sl1')); await p.waitForTimeout(150);
  await pin(p, 0.999); await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300);
  await pin(p, 0.46); await click(p, '#dock [data-act="surged100"]'); await p.waitForTimeout(300); await pin(p, null);
  check('Own sheet before a sync here: “look it up” and the tip to sync once', /Look up 47/.test(await dock(p)) && /sync once on this device/.test(await dock(p)));
  await p.close2();
  const sorcRows = Array.from({ length: 50 }, (_, i) => ({ lo: 2 * i + 1, hi: 2 * i + 2, t: 'Test effect ' + pad(2 * i + 1) + '–' + pad(2 * i + 2) }));
  // what the owner's sync leaves on their device (surgeKeep): stored straight away here
  const keep = (p, kind, rows) => p.evaluate(([k, r]) => ls.set(SURGE_KEY, Object.assign({ sorc: null, barb: null, at: Date.now() }, { [k]: r ? { rows: r, page: null } : null })), [kind, rows]);
  p = await openCalm(browser, 'wild-sorc'); await keep(p, 'sorc', sorcRows);
  await p.evaluate(() => castAt('Magic Missile', 1, 'sl1')); await p.waitForTimeout(150);
  await pin(p, 0.999); await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300);
  await pin(p, 0.46); await click(p, '#dock [data-act="surged100"]'); await p.waitForTimeout(300); await pin(p, null);
  const rowCard = await dock(p);
  check('Surge table: a 47 shows the owner’s own row 47–48, marked as from their sheet, no “look it up”', /Test effect 47–48/.test(rowCard) && /your own D&D Beyond sheet/.test(rowCard) && !/Look up/.test(rowCard), rowCard);
  check('Surge table: no page errors', !p.errs.length, p.errs); await p.close2();
  // a sync that found no table: "look it up", and no more tip
  p = await openCalm(browser, 'wild-sorc'); await keep(p, 'sorc', null);
  await p.evaluate(() => castAt('Magic Missile', 1, 'sl1')); await p.waitForTimeout(150);
  await pin(p, 0.999); await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300);
  await pin(p, 0.46); await click(p, '#dock [data-act="surged100"]'); await p.waitForTimeout(300); await pin(p, null);
  check('Synced, no table on the sheet: “look it up”, no tip', /Look up 47/.test(await dock(p)) && !/sync once/.test(await dock(p)));
  await p.close2();
  // someone else's sheet (shared with you) and a copy: never the rows, even with the key on this device
  for (const [who, stub] of [['a shared sheet', { mine: false, character: { id: 'rec1' } }], ['a copy', { copy: 'rec1', character: { id: 'rec2' } }]]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } }); await offlineExternal(ctx);
    await ctx.addInitScript(s => { window.SHEET = s; }, stub);
    const v = await ctx.newPage(); v.errs = []; v.on('pageerror', e => v.errs.push(e.message)); v.setDefaultTimeout(8000);
    await v.goto(url(SHEETS['wild-sorc'])); await v.waitForTimeout(900); await v.emulateMedia({ reducedMotion: 'reduce' });
    await keep(v, 'sorc', sorcRows);
    const got = await v.evaluate(() => ({ sfx: STORE_SFX, stored: surgeStored(), mine: surgeMine() }));
    await v.evaluate(() => { wildRoll = null; surgeRoll = { ed: 2024, spent: false, surged: true, d100: null, back: false }; surgeD100(); }); await v.waitForTimeout(300);
    const card = await v.evaluate(() => (document.querySelector('#dock .roll') || {}).innerText || '');
    check('Surge table: '+who+' shows “look it up”, never the rows', !!got.sfx && got.stored === null && !got.mine && /Look up/.test(card) && !/Test effect/.test(card) && !/sync once/.test(card), { got, card });
    await ctx.close();
  }
  // Controlled Chaos (Sorcerer 14): two d100s, both rows, pick one
  p = await openCalm(browser, fixtureSheet('wild-sorc', d => { d.classes[0].level = 14; }, 'wild-sorc-14')); await keep(p, 'sorc', sorcRows);
  await p.evaluate(() => castAt('Magic Missile', 1, 'sl1')); await p.waitForTimeout(150);
  await pin(p, 0.999); await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300); await pin(p, null);
  check('Controlled Chaos: the button rolls two d100s', /2 × d100/.test(await dock(p)));
  await p.evaluate(() => { ui.rolling = 'own'; }); await click(p, '#dock [data-act="surged100"]'); await p.waitForTimeout(250);
  check('Controlled Chaos with own dice: two d100 boxes', await p.evaluate(() => [...document.querySelectorAll('.ownask .ownbox .dc')].map(x => x.textContent).join() === 'd100,d100'));
  await typeOwn(p, [5, 88]);
  const cc = await dock(p);
  check('Controlled Chaos: both rows (05–06 and 87–88), pick one', /Test effect 05–06/.test(cc) && /Test effect 87–88/.test(cc) && /pick one of the two/.test(cc) && /Your own dice/.test(cc), cc);
  check('Controlled Chaos: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Surge check any time, and typed-in dice (sorcerer) ─────────────────────────────────────────────────────
  p = await openCalm(browser, 'wild-sorc');
  check('Tides of Chaos tracker: 🌀 Surge check button, no use spent', await p.evaluate(() => { const r = resBy('tides'), b = r.buttons.find(x => x.flow === 'surge'); return !!b && !b.n; }));
  const sbi = await p.evaluate(() => resBy('tides').buttons.findIndex(x => x.flow === 'surge'));
  await click(p, '[data-act="resbtn"][data-k="tides"][data-i="'+sbi+'"]'); await p.waitForTimeout(200);
  check('Surge check from the tracker: a card with Roll d20 and “I rolled it myself”, Tides of Chaos not spent', await p.evaluate(() => S.tides === 0 && !!document.querySelector('#dock [data-act="surge"][data-manual="1"].primary') && !!document.querySelector('#dock [data-act="ownroll"][data-step="surge"]')));
  await click(p, '#dock [data-act="ownroll"][data-step="surge"]'); await p.waitForTimeout(250);
  check('I rolled it myself: one d20 box', await p.evaluate(() => [...document.querySelectorAll('.ownask .ownbox .dc')].map(x => x.textContent).join() === 'd20'));
  await typeOwn(p, [25]);
  check('I rolled it myself: a 25 is refused, the card still waits', await p.evaluate(() => !!document.querySelector('.ownask') && surgeRoll.d20 == null));
  await typeOwn(p, [20]);
  check('Typed 20 (2024): the magic surges, from the tracker, marked as your own dice', await p.evaluate(() => surgeRoll.manual && surgeRoll.d20 === 20 && surgeRoll.surged && surgeRoll.srv.own) && /Your own dice/.test(await dock(p)));
  await click(p, '#dock [data-act="ownroll"][data-step="surged100"]'); await p.waitForTimeout(250);
  await typeOwn(p, [73]);
  check('Typed d100 73 without a table on the sheet: “look it up”', await p.evaluate(() => surgeRoll.d100 === 73) && /Look up 73 on the Wild Magic Surge table/.test(await dock(p)));
  // a manual check with Tides of Chaos spent (2024): no spell was cast, so it rolls the d20 (no surge by itself)
  await p.evaluate(() => { closeRoll(); S.tides = 1; save(); paintRes(); });
  await click(p, '[data-act="resbtn"][data-k="tides"][data-i="'+sbi+'"]'); await p.waitForTimeout(200);
  await pin(p, 0.5); await click(p, '#dock [data-act="surge"][data-manual="1"]'); await p.waitForTimeout(300); await pin(p, null);
  check('Manual check, 2024, Tides spent: the d20 is rolled (11), no surge, Tides stays spent', await p.evaluate(() => surgeRoll.manual && !surgeRoll.auto && surgeRoll.d20 === 11 && !surgeRoll.surged && S.tides === 1));
  await p.evaluate(() => closeRoll());
  await click(p, '[data-act="resbtn"][data-k="tides"][data-i="'+sbi+'"]'); await p.waitForTimeout(200);
  await pin(p, 0.999); await click(p, '#dock [data-act="surge"][data-manual="1"]'); await p.waitForTimeout(300); await pin(p, null);
  check('Manual check, 2024, Tides spent: a 20 surges and gives Tides back', await p.evaluate(() => surgeRoll.d20 === 20 && surgeRoll.surged && S.tides === 0));
  // the one-off button is there on a cast card too, and the app's own dice still work right after
  await p.evaluate(() => { closeRoll(); castAt('Shield', 1, 'sl1'); }); await p.waitForTimeout(200);
  check('Cast card: “I rolled it myself” beside the surge check', await p.evaluate(() => !!document.querySelector('#dock [data-act="ownroll"][data-step="surge"]')));
  await pin(p, 0.5); await click(p, '#dock [data-act="surge"]'); await p.waitForTimeout(300); await pin(p, null);
  check('The app’s own d20 as before (11, no entry box)', await p.evaluate(() => surgeRoll.d20 === 11 && !document.querySelector('.ownask') && !(surgeRoll.srv && surgeRoll.srv.own)));
  check('Surge (manual, typed): no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Path of Wild Magic Barbarian (2014, Barbarian 6) ────────────────────────────────────────────────────────
  p = await openCalm(browser, 'wild-barb');
  const wb = await p.evaluate(() => ({ w: D.wildBarb, ma: (RES.find(r => r.name === 'Magic Awareness') || {}), bm: (RES.find(r => r.name === 'Bolstering Magic') || {}), rb: RES.find(r => r.key === 'rage').buttons }));
  check('Wild Magic Barbarian: found (subclass), save DC 14 (8 + 3 + CON 3), no Backlash or Controlled Surge before 10 / 14', !!wb.w && wb.w.dc === 14 && !wb.w.backlash && !wb.w.twice, wb.w);
  check('Magic Awareness (proficiency bonus, 3) and Bolstering Magic (3) tracked with D&D Beyond’s numbers, in metres, long rest',
    wb.ma.max === 3 && wb.ma.emoji === '🔍' && /18 m/.test(wb.ma.desc) && wb.ma.short === 0 && wb.bm.max === 3 && wb.bm.emoji === '✨' && /d3/.test(wb.bm.desc), { ma: wb.ma, bm: wb.bm });
  check('Rage tracker: 🌀 Wild Surge (no use spent)', wb.rb && wb.rb.length === 1 && wb.rb[0].flow === 'wildSurge' && !wb.rb[0].n);
  await click(p, '[data-act="reson"][data-k="rage"]'); await p.waitForTimeout(200);
  check('Rage card: offers 🌀 Wild Surge and “I rolled it myself” (not forced: nothing rolled yet)', await p.evaluate(() => S.rage === 1 && !!document.querySelector('#dock [data-act="wildsurge"]') && !!document.querySelector('#dock [data-act="ownroll"][data-step="wildsurge"]') && !wildRoll));
  await pin(p, 0.5); await click(p, '#dock [data-act="wildsurge"]'); await p.waitForTimeout(300); await pin(p, null);
  const w1 = await dock(p);
  check('Wild Surge: a d8 (5), “look it up” on the Wild Magic table, the DC, no table text', await p.evaluate(() => JSON.stringify(wildRoll.vals) === '[5]') && /Look up 5 on the Wild Magic table/.test(w1) && /DC 14/.test(w1) && w1.length < 700, w1);
  // typed in: a d8 box, 9 refused, 3 used
  await p.evaluate(() => closeRoll()); await click(p, '[data-act="resbtn"][data-k="rage"][data-i="0"]'); await p.waitForTimeout(200);
  check('Rage tracker’s Wild Surge: a card with Roll d8 and “I rolled it myself”', await p.evaluate(() => !!document.querySelector('#dock [data-act="wildsurge"].primary') && !!document.querySelector('#dock [data-act="ownroll"][data-step="wildsurge"]')));
  await click(p, '#dock [data-act="ownroll"][data-step="wildsurge"]'); await p.waitForTimeout(250);
  await typeOwn(p, [9]);
  check('Wild Surge typed: a 9 on a d8 is refused', await p.evaluate(() => !!document.querySelector('.ownask') && /d8 shows a number from 1 to 8/.test(document.querySelector('.ownerr').textContent)));
  await typeOwn(p, [3]);
  check('Wild Surge typed: 3, marked as your own dice', await p.evaluate(() => JSON.stringify(wildRoll.vals) === '[3]' && wildRoll.srv.own) && /Look up 3/.test(await dock(p)));
  check('Raging strip: no Unstable Backlash before Barbarian 10', await p.evaluate(() => !document.querySelector('.activebar [data-act="wildready"]')));
  check('Wild Magic Barbarian: no page errors', !p.errs.length, p.errs); await p.close2();
  // Barbarian 10 with the player's own table (invented placeholder rows): Unstable Backlash on the Raging strip
  const barbRows = Array.from({ length: 8 }, (_, i) => ({ lo: i + 1, hi: i + 1, t: 'Test effect ' + (i + 1) }));
  p = await openCalm(browser, fixtureSheet('wild-barb', d => { d.classes[0].level = 10; }, 'wild-barb-10')); await keep(p, 'barb', barbRows);
  await click(p, '[data-act="reson"][data-k="rage"]'); await p.waitForTimeout(150); await p.evaluate(() => closeRoll()); await p.waitForTimeout(250);
  check('Barbarian 10: Unstable Backlash on the Raging strip', await p.evaluate(() => !!document.querySelector('.activebar [data-act="wildready"][data-why="backlash"]')));
  await click(p, '.activebar [data-act="wildready"]'); await p.waitForTimeout(200);
  await pin(p, 0.999); await click(p, '#dock [data-act="wildsurge"]'); await p.waitForTimeout(300); await pin(p, null);
  const ub = await dock(p);
  check('Unstable Backlash: its own title and rule, the player’s row 8 from their sheet', /Unstable Backlash/.test(ub) && /fail a saving throw while raging/.test(ub) && /Test effect 8/.test(ub) && /your own D&D Beyond sheet/.test(ub) && !/Look up/.test(ub), ub);
  check('Barbarian 10: no page errors', !p.errs.length, p.errs); await p.close2();
  // Barbarian 14: Controlled Surge, two d8s; doubles: any effect (the whole table from the sheet)
  p = await openCalm(browser, fixtureSheet('wild-barb', d => { d.classes[0].level = 14; }, 'wild-barb-14')); await keep(p, 'barb', barbRows);
  await click(p, '[data-act="reson"][data-k="rage"]'); await p.waitForTimeout(150);
  await pin(p, 0.3); await click(p, '#dock [data-act="wildsurge"]'); await p.waitForTimeout(300); await pin(p, null);
  const dbl = await dock(p);
  check('Controlled Surge: two d8s, doubles (3 and 3) → pick any effect, the whole table listed', await p.evaluate(() => JSON.stringify(wildRoll.vals) === '[3,3]') && /Doubles/.test(dbl) && /Test effect 1/.test(dbl) && /Test effect 8/.test(dbl), dbl);
  await p.evaluate(() => { closeRoll(); ui.rolling = 'own'; wildSurgeFlow(false, ''); }); await p.waitForTimeout(250);
  await typeOwn(p, [2, 7]);
  const two = await dock(p);
  check('Controlled Surge typed: 2 and 7 → both rows, pick one', /Test effect 2/.test(two) && /Test effect 7/.test(two) && /pick one of the two effects/.test(two), two);
  check('Barbarian 14: no page errors', !p.errs.length, p.errs); await p.close2();

  // ── Screenshots: every new card at phone width, light and dark ──────────────────────────────────────────────
  for (const scheme of ['light', 'dark']) {
    const s = '-'+scheme;
    p = await openCalm(browser, 'paladin-barb', 390, scheme);
    await p.evaluate(() => attackSetup('Longsword')); await p.waitForTimeout(250); await shot(p, 'xtra-reckless-setup'+s);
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
    // Wild Magic (3 Nov): the rage card's offer, the Wild Surge card (no table: look it up), a typed-in d20, the d100
    // with the player's own row (invented placeholder rows), the Wild Surge with a row, Unstable Backlash's strip
    p = await openCalm(browser, 'wild-barb', 390, scheme);
    await click(p, '[data-act="reson"][data-k="rage"]'); await p.waitForTimeout(300); await shot(p, 'wm-rage-offer'+s);
    await pin(p, 0.5); await click(p, '#dock [data-act="wildsurge"]'); await p.waitForTimeout(300); await pin(p, null); await shot(p, 'wm-wild-surge'+s);
    await p.evaluate(() => { closeRoll(); [...document.querySelectorAll('#res .resrow')].find(x => /Rage/.test(x.innerText)).scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(400); await shot(p, 'wm-rage-tracker'+s); await p.close2();
    p = await openCalm(browser, fixtureSheet('wild-barb', d => { d.classes[0].level = 10; }, 'wild-barb-10'), 390, scheme); await keep(p, 'barb', barbRows);
    await click(p, '[data-act="reson"][data-k="rage"]'); await p.waitForTimeout(150);
    await pin(p, 0.3); await click(p, '#dock [data-act="wildsurge"]'); await p.waitForTimeout(300); await pin(p, null); await shot(p, 'wm-wild-surge-row'+s);
    await p.evaluate(() => { closeRoll(); document.querySelector('.activebar').scrollIntoView({ block: 'start' }); }); await p.waitForTimeout(400); await shot(p, 'wm-backlash-strip'+s); await p.close2();
    p = await openCalm(browser, 'wild-sorc', 390, scheme); await keep(p, 'sorc', sorcRows);
    await p.evaluate(() => castAt('Magic Missile', 1, 'sl1')); await p.waitForTimeout(300); await shot(p, 'wm-cast-offer'+s);
    await click(p, '#dock [data-act="ownroll"][data-step="surge"]'); await p.waitForTimeout(300);
    const ins = await p.$$('.ownask input'); await ins[0].fill('20'); await p.waitForTimeout(100); await shot(p, 'wm-typed-d20'+s);
    await ins[0].press('Enter'); await p.waitForTimeout(300); await shot(p, 'wm-surge-typed'+s);
    await pin(p, 0.46); await click(p, '#dock [data-act="surged100"]'); await p.waitForTimeout(300); await pin(p, null); await shot(p, 'wm-d100-row'+s);
    await p.evaluate(() => { closeRoll(); [...document.querySelectorAll('#res .resrow')].find(x => /Tides of Chaos/.test(x.innerText)).scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(400); await shot(p, 'wm-tides-tracker'+s);
    check('Wild Magic screenshots ('+scheme+'): no page errors', !p.errs.length, p.errs); await p.close2();
  }
});
