/* ============================================================================
   §9  COMBOS — turn recipes: the pack's own (PACK.combos()) or automatic ones built from the sheet. Each "🎲 Roll"
   queues the combo's attacks through the roll flow (§8).
   A combo: { id, title, when, steps: [[A/B/F/M/R tag, text, button?]], formula, mode, roll: [{w, label, mode, …}] }.
   Defines: SIG_W (also the default favourite attack, §10), combos(), autoCombos(), rollCombo() (also the player's own, §9b myCombos).
   Relies on: PACK, DATA, D, RES, resBy, itemSpellOn (§2), parseDice (§4), startAttack / findW (§8), spell helpers (§8b).
   SIG_W is worked out as this file loads and again when the gear changes (sigWeapon, from §11 addedChanged; #392).
   The Combos tab itself is in §10.
   ============================================================================ */
// The weapon a combo step uses when it doesn't name one (the pack's signature weapon, else the first equipped).
// sigWeapon(): worked out again from the new D after equipping or attuning (§11 addedChanged; #392: the old copy kept the
// old to-hit and damage), keeping the same weapon by name when it's still there.
const sigWeapon = () => (PACK.signatureWeapon && PACK.signatureWeapon()) || D.weapons.find(w=>w.equipped) || D.weapons[0];
let SIG_W = sigWeapon();
// the combo list: the pack's hand-written combos, or the automatic ones
const combos = () => PACK.combos ? PACK.combos() : autoCombos();
// Automatic combos for characters without hand-written ones, built from simple rules over the sheet:
// a rider spell (Hex) + an attack cantrip, Quickened Spell + a spell and a cantrip, a bonus-action spell + a cantrip,
// Breath Weapon + Misty Step, Rage (recklessly from Barbarian 2; the Wild Surge on a Path of Wild Magic), Soulknife's two
// Psychic Blades, the Bard's Inspire + a cantrip, Flurry of Blows, Hunter's Mark, Divine Smite, and plain Extra Attack
// when none of the martial ones apply. At most six. (Class-extra combos: Menno's go, 9 Nov.)
let AUTO_COMBOS = null;
// Automatic combos (see above). Worked out on the first call and kept for the page, so they follow the sheet as it
// was then (a reload picks up new spells or favourites). Anything that throws just ends the list early.
function autoCombos(){
  if (AUTO_COMBOS) return AUTO_COMBOS;
  const out = [];
  try {
    // (Divine Favor adds to weapon hits only, so it makes no combo with a spell; both editions, #1288)
    const sp = (DATA.spells||[]).filter(x => (x.prepared || x.always || !x.level) && (x.from !== 'item' || itemSpellOn(x)) && x.name !== 'Divine Favor');
    // helpers: 🪄 Cast button, favourites first, a spell's damage dice and average size, action / bonus casting
    const castBtn = n => '<button class="btn small primary rollbtn" data-act="cast" data-spell="'+esc(n)+'">{{rolls.combos.cast}}</button>';
    const fav = n => spIsFav(n) ? 1 : 0;
    const dmgOf = (x, lvl) => spellGroups(x, lvl).map(g => diceTxt(g.x)).filter(Boolean).join(' + ');
    const size = x => spellGroups(x, x.level || 0).reduce((t, g) => t + (g.x ? g.x.n * (g.x.d + 1) / 2 + (g.x.flat||0) : 0), 0);
    const isAct = x => /1 action$/.test(x.castTime||''), isBonus = x => /bonus action/.test(x.castTime||'');
    // damage cantrips cast with an action, favourites and then the biggest first; best = the one combos use
    const cantrips = sp.filter(x => !x.level && isAct(x) && (x.dmg||[]).length).sort((a,b) => fav(b.name)-fav(a.name) || size(b)-size(a));
    const best = cantrips[0] || null;
    const how = x => x.attack ? '{{plain:rolls.combos.spellAttack}}' : x.save ? '{{plain:rolls.combos.save ability='+ABIL_NAME[ABIL[x.save-1]]+'}}' : '';
    // rider spells (Hex and the like): bonus action, concentration, extra damage with no save or attack of their own;
    // paired with the attack cantrip that makes the most beams
    const riders = sp.filter(x => isBonus(x) && x.conc && !x.save && !x.attack && !x.heal && (x.dmg||[]).length);
    const beams = x => { try { return spellCount(x, 0) || 1; } catch(_) { return 1; } };
    const riderC = cantrips.filter(x => x.attack).sort((a,b) => beams(b)-beams(a) || fav(b.name)-fav(a.name))[0];
    if (riders[0] && riderC) { const h = riders[0], c = riderC, nb = beams(c);
      out.push({ id:'auto-rider', title: h.name+' + '+c.name, when:'{{plain:rolls.combos.setItUpOnce}}',
        steps:[['B','{{plain:rolls.combos.castOnYourTarget name='+h.name+' level='+h.level+'}}', castBtn(h.name)],
               ['A','{{plain:rolls.combos.castAtIt name='+c.name+' how='+how(c)+'}}', castBtn(c.name)],
               ['F','{{plain:rolls.combos.riderEvery dice='+dmgOf(h, h.level)+' type='+(h.dmg[0].type||'')+' beams='+(nb > 1 ? ' {{plain:rolls.combos.riderBeams n='+nb+'}}' : '')+'}}']],
        formula: [c, h].map(x => spellGroups(x, x === h ? h.level : 0).map(g => g.x ? (g.x.n * nb)+'d'+g.x.d+(g.x.flat ? sgn(g.x.flat * nb) : '') : '').filter(Boolean).join(' + ')).filter(Boolean).join(' + ') }); }
    // Quickened Spell: a levelled action spell as a bonus action, then the best cantrip
    const quick = (DATA.actions||[]).some(a => /^Metamagic: Quickened Spell/.test(a.name)), sorc = RES.find(r => /Sorcery Points/.test(r.name));
    const lvlAct = sp.filter(x => x.level && isAct(x) && ((x.dmg||[]).length || x.heal)).sort((a,b) => fav(b.name)-fav(a.name) || b.level-a.level || size(b)-size(a));
    if (quick && sorc && lvlAct[0] && best) { const q = lvlAct[0];
      out.push({ id:'auto-quick', title:'{{plain:rolls.combos.quickTitle spell='+q.name+' other='+best.name+'}}', when:'{{plain:rolls.combos.twoSpellsInOne}}',
        steps:[['B','{{plain:rolls.combos.quickenedSpell2Sorcery name='+q.name+'}}', castBtn(q.name)],
               ['A','{{plain:rolls.combos.castWithYourAction name='+best.name+' how='+how(best)+'}}', castBtn(best.name)]],
        formula: [q.heal ? '' : dmgOf(q, q.level), dmgOf(best, 0)].filter(Boolean).join(' + ') }); }
    // a bonus-action spell + the best cantrip: at most one healing (Healing Word) and one other (Misty Step…)
    const bonusSp = sp.filter(x => isBonus(x) && !riders.includes(x)).sort((a,b) => fav(b.name)-fav(a.name) || (b.heal?1:0)-(a.heal?1:0));
    const NAME = {'Healing Word':'{{plain:rolls.combos.healAndHit}}', 'Misty Step':'{{plain:rolls.combos.blinkAndBlast}}', 'Mass Healing Word':'{{plain:rolls.combos.rallyAndBlast}}'};
    const pickB = bonusSp.filter(x => NAME[x.name] || (x.dmg||[]).length), heal1 = pickB.find(x => x.heal), other1 = pickB.find(x => !x.heal);
    [heal1, other1].filter(Boolean).forEach(b => { if (!best) return;
      out.push({ id: b.heal ? 'auto-b-heal' : 'auto-b-other', title: NAME[b.name] || (b.name+' + '+best.name), when: b.heal ? '{{plain:rolls.combos.pickAnAllyBack}}' : /Misty Step/.test(b.name) ? '{{plain:rolls.combos.teleport9MOut}}' : '{{plain:rolls.combos.aBonusActionSpell}}',
        steps:[['B','{{plain:rolls.combos.cast2 name='+b.name+'}}', castBtn(b.name)], ['A','{{plain:rolls.combos.cast3 name='+best.name+' how='+how(best)+'}}', castBtn(best.name)]],
        formula: [b.heal ? '' : dmgOf(b, b.level), dmgOf(best, 0)].filter(Boolean).join(' + ') }); });
    const breath = (DATA.actions||[]).find(a => /^Breath Weapon/.test(a.name)), escape = bonusSp.find(x => x.name === 'Misty Step');
    if (breath && escape) out.push({ id:'auto-breath', title:'{{plain:rolls.combos.breatheAndVanish}}', when:'{{plain:rolls.combos.hitAGroupWith}}',
      steps:[['A','{{plain:rolls.combos.takeTheAttackAction name='+breath.name+'}}'], ['B','{{plain:rolls.combos.castTeleport9M name='+escape.name+'}}', castBtn(escape.name)]], formula:'' });
    // martial combos: one bonus action per turn, so each of these is a different way to spend it
    const avg = w => { const p = parseDice(w.dice); return p.n*(p.d+1)/2 + w.dmgMod; };   // average damage of a weapon
    const melee = D.weapons.filter(x => x.equipped && !x.ranged && !x.unarmed && x.a === 'str').sort((a,b) => avg(b)-avg(a))[0];
    const bow = D.weapons.filter(x => x.equipped && x.ranged).sort((a,b) => avg(b)-avg(a))[0];
    const fist = D.weapons.filter(x => x.equipped && x.monkWeapon).sort((a,b) => avg(b)-avg(a))[0];
    const two = D.attacksPerAction >= 2, atkN = D.attacksPerAction, atkSteps = (w, extra) => Array.from({length:atkN}, (_, i) => ({w, label: i ? 'Extra Attack' : '{{plain:rolls.combos.firstAttack}}', ...(extra||{})}));
    const spend = (k, n, t) => '<button class="btn small rollbtn" data-act="spendres" data-k="'+k+'" data-n="'+n+'">'+t+'</button>';
    // Rage: recklessly (advantage) only from Barbarian 2, where Reckless Attack comes in; a Path of Wild Magic barbarian's
    // rage also starts a Wild Surge (the Rage card offers the d8 when it switches on)
    const rk = !!D.reckless, rMode = rk ? 'adv' : 'norm';
    if (resBy('rage') && melee) out.push({ id:'auto-rage', title:'{{plain:rolls.combos.rageAndSwing}}', when: rk ? '{{plain:rolls.combos.yourBigMeleeTurn}}' : '{{plain:rolls.combos.yourBigMeleeTurnPlain}}', mode:rMode,
      steps:[['B','{{plain:rolls.combos.rageBonusActionDamage damage='+D.rageDmg+'}}', '<button class="btn small rollbtn" data-act="reson" data-k="rage">{{rolls.combos.rage2}}</button>'],
             D.wildBarb && ['F','{{plain:rolls.combos.rageWildSurge}}'],
             ['A', rk ? '{{plain:rolls.combos.rageAttack weapon='+melee.name+' twice='+(two ? ' {{plain:rolls.combos.twiceExtra}}' : '')+'}}'
                      : '{{plain:rolls.combos.rageAttackPlain weapon='+melee.name+' twice='+(two ? ' {{plain:rolls.combos.twiceExtra}}' : '')+'}}'],
             D.berserker && !D.frenzy14 && ['F','{{plain:rolls.combos.frenzyYourFirstHit dice='+D.rageDmg+'}}']].filter(Boolean),
      formula: Array(atkN).fill(melee.dice+sgn(melee.dmgMod+D.rageDmg)).join(' + '), roll: atkSteps(melee, {mode:rMode}) });
    // Soulknife: the Attack action with one Psychic Blade (1d6), then the bonus-action blade (1d4); Sneak Attack once
    const blade = D.soulknife && findW('Psychic Blade'), blade2 = D.soulknife && findW('Psychic Blade (bonus action)');
    if (blade && blade2) out.push({ id:'auto-blades', title:'{{plain:rolls.combos.bladesTitle}}', when:'{{plain:rolls.combos.bladesWhen}}', mode:'norm',
      steps:[['A','{{plain:rolls.combos.bladesFirst hit='+sgn(blade.hit)+'}}'], ['B','{{plain:rolls.combos.bladesSecond}}'],
             D.sneakDice && ['F','{{plain:rolls.combos.bladesSneak dice='+D.sneakDice+'}}']].filter(Boolean),
      formula: blade.dice+sgn(blade.dmgMod)+' + '+blade2.dice+sgn(blade2.dmgMod),
      roll:[{w:blade, label:'{{plain:rolls.combos.firstAttack}}', mode:'norm'}, {w:blade2, label:'{{plain:rolls.combos.bladesBonusLabel}}', mode:'norm'}] });
    // Bard: give an ally Bardic Inspiration (bonus action, the tracker's 🎵 Inspire), then the best damage cantrip
    const biR = RES.find(r => (r.buttons||[]).some(b => b.flow === 'giveBI')), biI = biR ? biR.buttons.findIndex(b => b.flow === 'giveBI') : -1;
    if (biR && best) out.push({ id:'auto-inspire', title:'{{plain:rolls.combos.inspireTitle name='+best.name+'}}', when:'{{plain:rolls.combos.inspireWhen}}',
      steps:[['B','{{plain:rolls.combos.inspireStep die='+(D.biDie||'d6')+'}}', '<button class="btn small rollbtn" data-act="resbtn" data-k="'+biR.key+'" data-i="'+biI+'">{{rolls.combos.inspireBtn}}</button>'],
             ['A','{{plain:rolls.combos.cast3 name='+best.name+' how='+how(best)+'}}', castBtn(best.name)]],
      formula: dmgOf(best, 0) });
    if (resBy('focus') && fist) out.push({ id:'auto-flurry', title:'{{plain:rolls.combos.attackAndFlurry}}', when:'{{plain:rolls.combos.theMostHitsIn n='+(atkN+2)+'}}', mode:'norm',
      steps:[['A','{{plain:rolls.combos.flurryAttack weapon='+fist.name+' twice='+(two ? ' {{plain:rolls.combos.twice}}' : '')+'}}'], ['B','{{plain:rolls.combos.flurryOfBlowsTwo}}', spend('focus', 1, '{{rolls.combos.spend1}}')]],
      formula: Array(atkN).fill(fist.dice+sgn(fist.dmgMod)).concat(['1d'+parseDice(findW('Unarmed Strike').dice).d+sgn(findW('Unarmed Strike').dmgMod), '1d'+parseDice(findW('Unarmed Strike').dice).d+sgn(findW('Unarmed Strike').dmgMod)]).join(' + '),
      roll: atkSteps(fist, {mode:'norm'}).concat([{w:findW('Unarmed Strike'), label:'{{plain:rolls.combos.flurry1}}', mode:'norm'}, {w:findW('Unarmed Strike'), label:'{{plain:rolls.combos.flurry2}}', mode:'norm'}]) });
    const hm = sp.find(x => /^Hunter.s Mark$/.test(x.name));
    if (hm && bow) out.push({ id:'auto-mark', title:'{{plain:rolls.combos.markAndShoot}}', when:'{{plain:rolls.combos.markOneTargetThen}}', mode:'norm',
      steps:[['B','{{plain:rolls.combos.castHunterSMark}}', castBtn(hm.name)], ['A','{{plain:rolls.combos.markShoot weapon='+bow.name+' twice='+(two ? ' {{plain:rolls.combos.twice}}' : '')+'}}'], ['F','{{plain:rolls.combos.markEach colossus='+(resBy('hmfree') || D.colossus ? '; {{plain:rolls.combos.colossus}}' : '')+'}}']],
      formula: Array(atkN).fill(bow.dice+sgn(bow.dmgMod)+' + 1d6').join(' + '), roll: atkSteps(bow, {mode:'norm'}) });
    if ((D.smite || sp.some(x => x.name === 'Divine Smite')) && melee) out.push({ id:'auto-smite', title:'{{plain:rolls.combos.hitThenSmite}}', when:'{{plain:rolls.combos.saveYourSlotUntil}}', mode:'norm',
      steps:[['A','{{plain:rolls.combos.attackWithYour weapon='+melee.name+'}}'], ['B','{{plain:rolls.combos.itHitDivineSmite}}']],
      formula: melee.dice+sgn(melee.dmgMod)+' + 2d8', roll: atkSteps(melee, {mode:'norm'}) });
    // plain Extra Attack (level 5+ martial class) with the signature weapon, when no martial combo above covers it
    const ea = !out.some(c => /^auto-(rage|blades|flurry|mark|smite)$/.test(c.id)) && (DATA.classes||[]).some(c => /Fighter|Barbarian|Monk|Paladin|Ranger/.test(c.name) && c.level >= 5), w = SIG_W;
    if (ea && w) out.push({ id:'auto-ea', title:'Extra Attack', when:'{{plain:rolls.combos.twoAttacksWithOne}}', mode:'norm',
      steps:[['A','{{plain:rolls.combos.attackWithYourTo weapon='+w.name.toLowerCase()+' hit='+sgn(w.hit)+'}}'], ['A','{{plain:rolls.combos.extraAttackASecond}}']], formula: w.dice+sgn(w.dmgMod)+' + '+w.dice+sgn(w.dmgMod),
      roll:[{label:'{{plain:rolls.combos.firstAttack}}'},{label:'Extra Attack'}] });
  } catch (e) { console.warn('auto combos', e); }
  return (AUTO_COMBOS = out.slice(0, 6));
}
// 🎲 Roll on a combo card: queue its attacks through the roll flow (steps without a weapon use SIG_W)
function rollCombo(id){
  const cb = combos().find(x=>x.id===id) || myCombos().find(x=>x.id===id); if (!cb || !cb.roll) return;   // (myCombos: the player's own, §9b)
  const mode = cb.mode || 'adv';
  // Step 1 uses the combo's mode (default advantage); later steps use their own `mode`, else advantage.
  const specs = cb.roll.map((o,i) => ({ w:o.w || SIG_W, mode: o.mode || (i===0 ? mode : 'adv'), sneak:o.sneak, savage:o.savage, noMod:o.noMod, label:o.label }));
  const [first, ...rest] = specs, n = specs.length;
  startAttack(first.w, {...first, title:cbTitle(cb), queue:rest, n, step: n>1 ? '{{rolls.attack.stepFirst total='+n+'}}' : ''});
}

