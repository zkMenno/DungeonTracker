
/* ============================================================================
   CLASS MODULES — the rules of one class, subclass or species, as plug-ins the engine reads.
   A character loads every module whose key matches one of its classes (by name) or whose match(DATA) is true
   (species and the like). Modules run lazily (inside derive and at render time), like PACK, so they may use
   engine globals: D, S, sgn, esc, optRow, ob, hasBoost, sdLeft…  Never touch those at the top level.
   Loaded before the pack and the engine, as /engine/classes.js (tools/build.js). The engine collects the matching ones in MODS (activeModules, src/engine/01-model.js).

   A module may define:
     match(DATA)   → true when it applies (default: a class with the module's name)
     derive(x)     → numbers merged into D. x = {c, lvl(name), act(name), actRe(RegExp), ed(name), mod, pb, sgn}.
                     act finds a D&D Beyond action by exact name, actRe by pattern; ed(name) is that class's rules
                     edition (2014 or 2024, from compact(); D.ed is the starting class's, D.edOf(name) the same as x.ed).
                     attacksPerAction is merged with Math.max; everything else by assignment.
     resources(D)  → [{ key, name, max, used,           key = short id in the play state S (not a core key)
                        die?, chip?, desc,               shown in Action Resources
                        short: 'all' | n | 0,            given back on a short rest (long rest gives all back)
                        unit: [one, many],               "1 Second Wind" / "all Second Wind uses"
                        label?, emoji?,                  short name + icon on the restore sheet
                        terms: [glossary terms],         their bubbles show this tracker
                        button?: {act, label, use},      a quick-use button (panel label / bubble label)
                        pool?: true,                     a pool of points (Lay on Hands): −5 / −1 / +1 instead of pips
                        toggle?: {on, off, onChip, onDesc, noSpells?, start?, end?},   an on/off state (Rage): on spends a use;
                                                         end() runs on its off button and may return a note (Frenzy)
                        buttons?: [{label, n, title, tip?, when?, note | attacks:{w, n} | heal | healRoll | activate,
                                    restore?, gain?, make?, choices?, recover?}],
                                                         spend buttons (Focus); healRoll: a rolled self-heal;
                                                         restore: a tracker key to refill (all of it);
                                                         gain {key, n}: up to n used uses of another tracker back;
                                                         make {from, cost, to, n?}: spend cost of one tracker to
                                                           refill n (default 1) of another (Flexible Casting);
                                                         choices [{label, gain | make}]: a sheet to pick one from;
                                                         recover {budget, maxLevel}: the slot-recovery picker
                                                           (Arcane Recovery). Keys: a tracker key or its name, or a
                                                           function returning one. See effectReady() in 10-panels.
                        spell?, freeOf?,                 a spell resource; freeOf = free casts of that spell (not a slot)
                        ddb: 'Actions → …' }]            where to tick it in D&D Beyond
     checkRows(k)  → [html] extra option rows on a check or save sheet (k = the open check)
     autos         → { '<D&D Beyond action name, or a RegExp source matched whole>': (D, ed, a, key) => overrides }:
                     adjusts an automatic counter (02-boot) without taking it over: short, pool, emoji, label, desc,
                     buttons, toggle, terms (added). Its maximum and used count stay D&D Beyond's. key = its tracker key.
                     Runs while the trackers are built: engine helpers defined later in 02-boot (esc, ORD…) aren't there yet.
     riders(w, c)    → extra damage on a hit (see §8 Riders in 08-roll-flow): Sneak Attack, Rage, Divine Smite…
     hitRiders(w, c) → the same for the attack roll, listed on the hit step: Precision Attack, Sacred Weapon, Reckless
                       Attack (a note only: its advantage is picked on the mode step), Homing Strikes
     actives(D)      → [{ key, chip, desc, off? }] on/off states (no off: it ends with something else, a 2014 Frenzy) switched on by a resource button (activate: key) or a
                       setup row (Reckless Attack); shown as a strip on the Combat tab while on
     advNote(w)      → a reason this weapon attack can have advantage, shown on the attack setup (Reckless Attack)
     advNow(w)       → a reason this attack HAS advantage right now (Reckless Attack switched on): the mode step
                       suggests Advantage and says why (combined with the conditions' own suggestion)
     setupRows(w)    → [[button html, text]] option rows on the attack setup (the button to go reckless)
     weapons(x)      → extra attacks for the Combat tab, in derive()'s weapon shape (Soulknife's Psychic Blades);
                       x is derive's x plus ftToM (feet → metres). Run inside derive, so no engine globals.
     afterCast(sp, r)→ an offer shown on the card of a spell just cast (r = the slot resource spent, or null):
                       { act, label, note, own? } (Wild Magic Surge; own: also "✍️ I rolled physical dice", §8c ownOpt). act is a data-act the engine handles (§8c).
     toggle.offer    → (on a toggle) { act, label, note }: an offer on the card that opens when the state is switched on
                       (Rage → 🌀 Wild Surge, §8c); not forced, the player taps it or not
     toggle.extra    → (on a toggle) [{ act, label, why? }]: more buttons on the state's strip on the Combat tab while
                       it's on (Unstable Backlash); act is a data-act the engine handles, why goes along as data-why
     buttons[].flow  → (on a resource button) the name of a short roll flow in CLASS_FLOWS (§8c) to open after the
                       use is spent (Bardic Inspiration: give one)
     longRestNote  → string, a reminder on the long-rest drawer
     subs          → the subclass names (or parts of them) this module tracks; any other subclass gets a note

   EDITIONS: the 2024 and 2014 rules differ mostly in what comes back on a rest (Rage, Channel Divinity, Wild Shape,
   hit dice). Modules read x.ed / D.edOf and pick the rule; data saved before v4 counts as 2024.
   NAMES: only some D&D Beyond action names have been seen in real data (Rage (Enter), Channel Divinity, Font of
   Magic: Sorcery Points, Magical Cunning…). For the rest (Cleric, Druid, Wizard, every 2014 class) modules match
   loosely (actRe, RegExp keys in autos) and fall back to the rules' numbers when nothing matches.
   resources(D) also runs while the trackers are built, before esc() exists: escape D&D Beyond text with plainEsc.
   ============================================================================ */
// HTML-escapes D&D Beyond text for a module's notes (the engine's esc() isn't defined yet when resources() run)
const plainEsc = t => String(t == null ? '' : t).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
// Reckless Attack counts for melee weapon attacks that use Strength (not spells, not ranged or thrown-as-ranged)
const recklessOK = w => !!w && !w.spell && !w.ranged && w.a === 'str';
// a spell that belongs to the Sorcerer (its list, or also on it): Wild Magic Surge only follows those
const sorcSpell = sp => !!sp && (sp.from === 'Sorcerer' || (sp.alsoFrom || []).includes('Sorcerer'));
// The Bard's tracker buttons (D&D Beyond's counter or the module's own): 🎵 Inspire spends a use and opens the give
// flow (§8c giveBI: shows the die, can roll it for the ally at the table); Cutting Words for College of Lore.
const bardButtons = D => [{ label:'🎵 Inspire', n:1, title:'Bardic Inspiration', flow:'giveBI', die:D.biDie },
  D.lore && { label:'✂️ Cutting Words', n:1, title:'Cutting Words', note:'Reaction: when a creature within 18 m makes a damage roll or succeeds on an ability check or attack roll:<ul><li>roll a <b>'+D.biDie+'</b></li><li>subtract it from that roll</li></ul>'   /* (a list: the die no longer breaks the sentence in three, H13-24) */ }].filter(Boolean);
// Giant's Might (Rune Knight) switched on: its automatic counter (§2, autos in the Fighter module) is active
const giantOn = () => typeof RES !== 'undefined' && RES.some(r => r.toggle && /^Giant[’']s Might$/.test(r.name) && S.active && S.active[r.key]);
// its extra die: 1d6, 1d8 from Fighter 10 (Great Stature), 1d10 from Fighter 18 (Runic Juggernaut)
const giantDie = () => { const l = ((DATA.classes || []).find(c => c.name === 'Fighter') || {}).level || 0; return '1d'+(l >= 18 ? 10 : l >= 10 ? 8 : 6); };
// one class of this character ({} when it has none), and the class strikes a Cleric or Druid picks from: false once
// D&D Beyond says the other one (Potent Spellcasting) was picked, else offered (#1250: no real sheet with the choice seen yet)
const classOf = n => (DATA.classes || []).find(c => c.name === n) || {};
const strikePick = n => { const o = DATA.classOpts || []; return o.includes(n) || !o.includes('Potent Spellcasting'); };
// a 2014 domain's Divine Strike has one damage type (War: the weapon's own)
const DOMAIN_STRIKE = { Life:'Radiant', Twilight:'Radiant', Tempest:'Thunder', Trickery:'Poison', Nature:'Cold, fire or lightning', Forge:'Fire', Order:'Psychic', Death:'Necrotic' };
const CLASS_MODULES = {
  // ---- Fighter (Battle Master tracked) ----
  Fighter: {
    subs: ['Battle Master', 'Rune Knight'],   // subclasses with their own tracking (subclassNote, §11); others show as text.
    // Rune Knight (#198 item 9): Giant's Might and each rune's uses come with D&D Beyond's action data, so §2's automatic counters track them.
    // Giant's Might (Menno, 25 Nov: "doesn't translate into damage rolls"): its counter becomes an on/off state (autos
    // below), and while it's on the first weapon hit of your turn gets the extra die by itself (riders; Menno, 31 Dec, before
    // that a tap). Remove gives it to a later attack.
    // Second Wind (heal 1d10 + level), Action Surge, superiority dice (d8 → d12 by level), Extra Attack: 2 attacks at 5,
    // 3 at 11, 4 at 20 (both editions; #392: it stopped at 2)
    derive: x => {
      const f = x.lvl('Fighter'), sw = x.act('Second Wind'), surge = x.act('Action Surge'), sup = x.act('Superiority Dice');
      return { fighter: f, attacksPerAction: f >= 20 ? 4 : f >= 11 ? 3 : f >= 5 ? 2 : 1,
        secondWind: sw ? {max: sw.max, used: sw.used, heal: '1d10'+x.sgn(f)} : null,
        actionSurge: surge ? {max: surge.max, used: surge.used} : null,
        superiorityDice: sup ? {max: sup.max, used: sup.used, die: f >= 18 ? 'd12' : f >= 10 ? 'd10' : 'd8'} : null,
        maneuvers: x.c.maneuvers || [], maneuverDC: 8 + x.pb + Math.max(x.mod.str, x.mod.dex) };
    },
    resources: D => [
      D.secondWind && { key:'sw', name:'Second Wind', emoji:'💨', max:D.secondWind.max, used:D.secondWind.used, chip:'👤 self only',
        desc:'Bonus action, heal yourself '+D.secondWind.heal+'. Tactical Mind: spend a use to add 1d10 to a failed ability check (kept if it still fails).',
        short:1, unit:['Second Wind','Second Wind uses'], terms:['Second Wind','Tactical Mind'],
        button:{act:'secondwind', label:'❤️‍🩹 Heal', use:'💨 Use', roll:true}, ddb:'Actions → Second Wind' },
      D.actionSurge && { key:'as', name:'Action Surge', emoji:'⚡', max:D.actionSurge.max, used:D.actionSurge.used, chip:'👤 self only',
        desc:'One extra action for you. Back on a short rest.', short:'all', unit:['Action Surge','Action Surges'], terms:['Action Surge'],
        ddb:'Actions → Action Surge' },
      D.superiorityDice && { key:'sd', name:'Superiority Dice', label:'Superiority', emoji:'⚔️', max:D.superiorityDice.max, used:D.superiorityDice.used,
        die:D.superiorityDice.die, desc:'Fuel for maneuvers — Precision Attack, Menacing Attack, Commanding Presence. Back on a short or long rest.',
        short:'all', unit:['Superiority Die','Superiority Dice'],
        terms:['Superiority Dice','Battle Master','Combat Superiority','Precision Attack','Menacing Attack','Commanding Presence'],
        ddb:'Actions → Superiority Dice' }
    ],
    // Commanding Presence (Battle Master) on social checks, Tactical Mind on any failed ability check
    checkRows: k => {
      const sd = sdLeft(), isSave = / save$/.test(k.label), rows = [];
      if (giantOn() && /^(Strength|Athletics)/.test(k.label)) rows.push(optRow('🗿 Giant’s Might', [['', 'Advantage on Strength checks and saves: roll with advantage.']]));
      if (D.superiorityDice && /^(Intimidation|Performance|Persuasion)$/.test(k.label))
        rows.push(optRow('', [sd && !k.cmd && { key: 'commanding', name: 'Commanding Presence', tip: 'Spend a superiority die and add a '+D.superiorityDice.die+' to this check.', status: sd+' '+D.superiorityDice.die+' left', b: ob('maneuver','🗣️ +'+D.superiorityDice.die,' data-man="commanding"') }]));
      if (!isSave && D.secondWind && S.sw < D.secondWind.max)
        rows.push(optRow('', [!hasBoost(k,'tactical') && { name: 'Tactical Mind', status: (D.secondWind.max-S.sw)+' Second Wind left', b: ob('boost','🧠 +d10',' data-k="tactical" data-s="10"') }]));
      return rows;
    },
    // Precision Attack (Battle Master): a superiority die on the attack roll, after you see it. One maneuver per attack.
    hitRiders: (w, c) => {
      if (!D.superiorityDice || w.spell || (c.dmg && c.dmg.rid.menacing)) return [];
      const die = D.superiorityDice.die;
      return [{ key:'precision', label:'Precision Attack', short:'Precision', emoji:'🎯', dice:'1'+die, cost:{ key:'sd', n:1 }, fx:'precision',
        note:'Missed by a little? Spend a superiority die and add a '+die+' to this roll.' }];
    },
    // Menacing Attack (Battle Master): a superiority die on damage. Giant's Might (Rune Knight): +1d6 once per turn
    // while it's on, added by itself (Menno, 31 Dec; not when the attack already carries it, the Giant's Might combo's own 1d6)
    riders: (w, c) => {
      const giant = !w.spell && giantOn() && !(w.xdmg || []).some(x => /Giant/.test(x.src || '')) && { key:'giant', label:'Giant’s Might', short:'Giant', emoji:'🗿',
        dice:giantDie(), type:w.dmgType, once:'turn', auto:true, mine:true, note:'You’re enlarged: once on each of your turns, one weapon attack or unarmed strike deals an extra '+giantDie()+' damage. Added for you; remove it if you used it already this turn.' };
      if (!D.superiorityDice || w.spell || (c.hrid && c.hrid.precision)) return giant ? [giant] : [];
      const die = D.superiorityDice.die;
      return [giant, { key:'menacing', label:'Menacing Attack', short:'Menacing', emoji:'👹', dice:'1'+die, cost:{ key:'sd', n:1 }, fx:'menacing', after:'DC '+D.maneuverDC+' WIS save or Frightened', tag:'DC '+D.maneuverDC+' WIS',
        note:'Spend a superiority die: add a '+die+' to damage. The target makes a <b>DC '+D.maneuverDC+' WIS save</b> or is Frightened until the end of your next turn.' }];
    },
    // Giant's Might's own uses stay D&D Beyond's; the module makes the counter an on/off state (Grow / Shrink back)
    autos: {
      'Giant[’\']s Might': () => ({ emoji:'🗿', terms:['Giant’s Might', "Giant's Might"],
        desc:'Bonus action: you become Large for 1 minute. Advantage on Strength checks and saves, and once on each of your turns one weapon attack or unarmed strike deals an extra '+giantDie()+'.',
        toggle:{ on:'🗿 Grow', off:'Shrink back', onChip:'🗿 Giant’s Might',
          onDesc:'You’re <b>Large</b> for 1 minute. <b>Advantage</b> on Strength checks and saves. Once on each of your turns, <b>+'+giantDie()+'</b> on one weapon attack or unarmed strike, added to the damage for you.' } }) },
    longRestNote: 'you can swap one Fighter weapon mastery'
  },
  // ---- Rogue (Soulknife tracked) ----
  Rogue: {
    // (Thief: nothing to count, Fast Hands and Second-Story Work are text; AppTester-04 check, 8 Nov: its "tracking is
    // coming" note promised something there is no need for. Swashbuckler, the same (Menno, 8 Nov): Fancy Footwork,
    // Rakish Audacity, Panache and Elegant Maneuver have no uses; the one that has, Master Duelist (Rogue 17, once per
    // short or long rest, both editions), is a limited-use action in D&D Beyond, so it gets an automatic counter
    // (§2 automatic counters; autos below give it its icon and words).)
    subs: ['Soulknife', 'Thief', 'Swashbuckler', 'Arcane Trickster'],   // subclasses with their own tracking or nothing to track (subclassNote, §11); others show as text.
    // Arcane Trickster (#198 item 9): spell slots as a third caster (§2 boot) and its spells on the Spells tab.
    autos: {
      'Master Duelist': () => ({ emoji:'🤺', label:'Master Duelist', short:'all',
        desc:'Missed with an attack roll? Roll it again with advantage. Once per short or long rest.' }) },
    // Sneak Attack dice: 1d6 per two Rogue levels, rounded up. Soulknife (Rogue 3): Psionic Energy dice.
    // Die size by Rogue level, both editions: d6, d8 at 5, d10 at 11, d12 at 17. How many: 2014 (Tasha's) twice the
    // proficiency bonus; 2024 by level, 4 / 6 at 5 / 8 at 9 / 10 at 13 / 12 at 17. D&D Beyond's own count wins when it
    // lists the dice as a limited use (an action named "Psionic Power…" or "Psionic Energy…" with uses).
    derive: x => { const r = x.lvl('Rogue'), ed = x.ed('Rogue'), k = x.c.classes.find(c => c.name === 'Rogue');
      const soul = r >= 3 && (/Soulknife/i.test(k && k.sub || '') || ((k && k.features) || []).some(f => /^Psychic Blades$/i.test(f.name)));
      const pa = x.c.actions.find(a => /^Psionic (Power|Energy)/i.test(a.name) && a.max);
      return { rogue: r, rogueEd: ed, sneakDice: Math.ceil(r/2), soulknife: soul,
        psi: soul ? { max: (pa && pa.max) || (ed === 2014 ? 2*x.pb : r >= 17 ? 12 : r >= 13 ? 10 : r >= 9 ? 8 : r >= 5 ? 6 : 4), used: pa ? Math.min(pa.used, pa.max) : 0,
          die: 'd'+(r >= 17 ? 12 : r >= 11 ? 10 : r >= 5 ? 8 : 6), name: pa ? pa.name : 'Psionic Energy' } : null }; },
    // Psionic Energy dice. 2024: one back on a short rest. 2014 (Tasha's): none on a short rest, but once per short
    // rest a bonus action gives one back (its own one-use tracker, so the button can't be used twice).
    resources: D => !D.psi ? [] : [{ key:'psi', name:'Psionic Energy', label:'Psionic dice', emoji:'🔮', max:D.psi.max, used:D.psi.used, die:D.psi.die,
        short: D.rogueEd === 2014 ? 0 : 1, unit:['Psionic Energy die','Psionic Energy dice'], ddb:'Actions → '+D.psi.name,
        terms:['Psionic Energy','Psionic Power','Psionic Energy Dice','Psi-Bolstered Knack','Psychic Whispers','Homing Strikes', D.psi.name],
        desc:'Fuel for Psi-Bolstered Knack (on a failed check), Psychic Whispers'+(D.rogue >= 9 ? ' and Homing Strikes' : '')+'. '+(D.rogueEd === 2014 ? 'All back on a long rest.' : 'One back on a short rest, all on a long rest.'),
        buttons:[{ label:'💭 Whispers', n:1, title:'Psychic Whispers', note:'Action: pick creatures you can see, up to your proficiency bonus. Roll a <b>'+D.psi.die+'</b>: for that many hours you and they can speak mind to mind (within 1.5 km). The first use after a long rest is free: give the die back with the pips if so.' }] },
      D.rogueEd === 2014 && { key:'psiback', name:'Psionic Power: regain', label:'Regain a die', emoji:'♻️', max:1, used:0, short:'all', unit:['use','uses'], terms:[],
        desc:'Bonus action: one Psionic Energy die back. Once per short rest.',
        buttons:[{ label:'♻️ Regain one', n:1, title:'Psionic Power', note:'Bonus action.', gain:{ key:'psi', n:1 } }] }],
    // Psychic Blades (Soulknife 3): two attacks on the Combat tab. Simple melee, Finesse, Thrown (2014: 18 m, no long
    // range; 2024: 18/36 m and the Vex mastery), psychic damage: 1d6 on the Attack action, 1d4 for the bonus-action
    // blade right after. The ability modifier is added to both (the bonus blade isn't two-weapon fighting).
    weapons: x => { const r = x.lvl('Rogue'), ed = x.ed('Rogue'), k = x.c.classes.find(c => c.name === 'Rogue');
      if (r < 3 || !(/Soulknife/i.test(k && k.sub || '') || ((k && k.features) || []).some(f => /^Psychic Blades$/i.test(f.name)))) return [];
      const a = x.mod.dex >= x.mod.str ? 'dex' : 'str', hit = x.mod[a] + x.pb, range = '1.5 m, thrown '+x.ftToM(60)+(ed === 2014 ? '' : '/'+x.ftToM(120))+' m';
      const blade = (name, dice) => ({ name, ranged:false, finesse:true, light:false, a, hit, dice, dmgMod: x.mod[a], dmgType:'Psychic', equipped:true, added:false,
        versatile:null, range, thrownHit: hit, mastery: ed === 2014 ? null : 'Vex', base:'Psychic Blade', xdmg:[], twoHanded:false, ammoKind:null, masteryOnItem:null,
        props:['Finesse','Thrown'], psiBlade:true });
      return [blade('Psychic Blade', '1d6'), blade('Psychic Blade (bonus action)', '1d4')]; },
    // Steady Aim (Rogue 3): bonus action, advantage on your next attack if you haven't moved this turn
    advNote: w => !w.spell && D.rogue >= 3 ? 'Steady Aim (bonus action, don’t move this turn)' : '',
    // Homing Strikes (Soulknife 9, Soul Blades): a missed Psychic Blade attack gets a Psionic Energy die added; the
    // die is only spent if the attack then hits, so removing the rider gives it back
    hitRiders: (w, c) => !D.psi || D.rogue < 9 || !w.psiBlade ? [] : [{ key:'homing', label:'Homing Strikes', short:'Homing', emoji:'🔮', dice:'1'+D.psi.die, cost:{ key:'psi', n:1 }, fx:'precision',
      note:'Missed? Add a Psionic Energy die. Still a miss? Remove it and the die comes back.' }],
    // Psi-Bolstered Knack (Soulknife 3): a failed ability check with a skill or tool you're proficient in gets a
    // Psionic Energy die added; the die is only spent if the check then succeeds (↩ gives it back). Not on saves,
    // initiative or plain ability checks.
    checkRows: k => {
      if (!D.psi || / save$| check$|^Initiative$/.test(k.label)) return [];
      const sk = D.skills.find(s => s.name === k.label), prof = sk ? sk.prof : D.profs.tools.includes(k.label);
      if (!prof) return [];
      const left = D.psi.max - S.psi, on = (k.boosts || []).find(b => b.k === 'knack'), die = +D.psi.die.slice(1);
      return [optRow('🔮 Soulknife', [
        !on && left > 0 && { key: 'knack', name: 'Psi-Bolstered Knack', tip: 'Failed? Add a Psionic Energy die. It’s only spent if you now succeed.', status: left+' '+(left === 1 ? 'die' : 'dice')+' left', b: ob('boost','🔮 +'+D.psi.die,' data-k="knack" data-s="'+die+'"') },
        on && !on.back && [ob('knackback','↩ Still failed'), 'Still a fail? The Psionic Energy die comes back.'],
        on && on.back && ['', '↩ The die came back: the check still failed.']])];
    },
    // Sneak Attack: finesse or ranged, never with disadvantage, once per turn (combos turn it off on later shots). With
    // advantage it always counts, so it adds itself; else the player says if an ally is close
    riders: (w, c) => {
      if (!saOK(w) || c.o.sneak === false || (c.t && c.mode === 'dis')) return [];
      return [{ key:'sneak', pri:-1, label:'Sneak Attack', emoji:'🗡️', dice: D.sneakDice+'d6', once:'turn', auto: !!c.t && c.mode === 'adv',
        tag: c.mode === 'adv' && c.t ? '✓ advantage, it counts' : '',
        note: (c.mode === 'adv' && c.t ? 'You had advantage, so it counts. ' : '')+'It needs advantage, an ally within 1.5 m of the target, or one-on-one in melee.' }];
    }
  },
  // ---- Martial classes (built around Dagny Stoutreed: Barbarian / Paladin / Monk / Ranger) ----
  Barbarian: {
    subs: ['Berserker', 'Wild Magic'],   // subclasses with their own tracking (subclassNote, §11); others show as text
    // Rage uses (from D&D Beyond, or by level), rage damage +2/+3/+4, Berserker subclass, Extra Attack at 5.
    // Path of Wild Magic (Tasha's, 2014 rules; not in the 2024 Player's Handbook), from Barbarian 3: found like the Wild
    // Magic Sorcerer, by the subclass name or its "Wild Surge" feature. wildBarb: the Wild Surge d8 when a rage starts
    // (§8c wildSurgeFlow), Unstable Backlash at 10 (surge again while raging), Controlled Surge at 14 (roll twice, pick;
    // doubles: pick any) and the save DC its effects use (8 + proficiency bonus + Constitution). The player's own table
    // rows, if any, are on their own device only (surgeStored, §2), never derived here. Magic Awareness and Bolstering Magic are D&D
    // Beyond's own counters (autos below), so their uses are D&D Beyond's.
    derive: x => { const b = x.lvl('Barbarian'), r = x.act('Rage (Enter)') || x.act('Rage') || x.actRe(/^Rage\b(?!.*Damage)/i), k = x.c.classes.find(c => c.name === 'Barbarian');
      const feats = (k && k.features) || [], has = n => feats.some(f => f.name === n), ws = feats.find(f => /^Wild Surge$/i.test(f.name));
      const wild = b >= 3 && (/Wild Magic/i.test(k && k.sub || '') || !!ws);
      return { barbarian: b, barbEd: x.ed('Barbarian'), attacksPerAction: b >= 5 ? 2 : 1, rageDmg: b >= 16 ? 4 : b >= 9 ? 3 : 2, berserker: /Berserker/.test(k && k.sub || ''), reckless: b >= 2, zealot: b >= 3 && /Zealot/.test(k && k.sub || ''),
        frenzy14: b >= 3 && x.ed('Barbarian') === 2014 && /Berserker/.test(k && k.sub || ''),
        rage: { max: (r && r.max) || (b >= 17 ? 6 : b >= 12 ? 5 : b >= 6 ? 4 : b >= 3 ? 3 : 2), used: r ? r.used : 0 },
        wildBarb: wild ? { dc: 8 + x.pb + x.mod.con, backlash: b >= 10 || has('Unstable Backlash'), twice: b >= 14 || has('Controlled Surge'),
          } : null }; },
    // 2024: one Rage back on a short rest; 2014: back on a long rest only
    resources: D => [{ key:'rage', name:'Rage', emoji:'🔥', max:D.rage.max, used:D.rage.used, short: D.barbEd === 2014 ? 0 : 1, unit:['Rage','Rages'], terms:['Rage','Rage (Enter)'].concat(D.wildBarb ? ['Wild Surge','Unstable Backlash','Controlled Surge'] : []), ddb:'Actions → Rage (Enter)',
      // (a 2014 rage lasts 1 minute and can't be kept going with a bonus action; AppTester-04 check, 8 Nov)
      desc:'Bonus action, lasts '+(D.barbEd === 2014 ? '1 minute' : '10 minutes')+'. +'+D.rageDmg+' damage on Strength attacks, advantage on Strength checks and saves, resistance to bludgeoning, piercing and slashing. '+(D.barbEd === 2014 ? 'All back on a long rest.' : 'One use back on a short rest.'),
      // Path of Wild Magic: 🌀 Wild Surge any time (the DM may call for one, or the player forgot to tap it), no use spent.
      // 2014 Berserker: 😤 Frenzy while raging switches on the frenzy (its strip, actives below; its exhaustion when the
      // rage ends, toggle.end)
      buttons: D.wildBarb ? [{ label:'🌀 Wild Surge', n:0, title:'Wild Surge', flow:'wildSurge' }]
        : D.frenzy14 ? [{ label:'😤 Frenzy', n:0, title:'Frenzy', activate:'frenzy', when: () => !!S.active.rage && !S.active.frenzy,
          tip:'Only while raging', note:'You’re in a frenzy for the rest of this rage: on each of your turns after this one, you can make <b>one melee weapon attack as a bonus action</b>. When the rage ends, you suffer <b>one level of exhaustion</b>.' }] : undefined,
      toggle:{ on:'🔥 Rage', off:'End rage', onChip:'🔥 Raging',
        // Path of Wild Magic: the rage card offers the Wild Surge d8 (§8c), and the Raging strip Unstable Backlash
        offer: D.wildBarb ? { act:'wildsurge', label:'🌀 Wild Surge', note:'<b>Wild Surge</b>: you entered your rage, so roll a d8 on the Wild Magic table.' } : undefined,
        extra: D.wildBarb && D.wildBarb.backlash ? [{ act:'wildready', label:'🌀 Unstable Backlash', why:'backlash' }] : undefined,
        onDesc:'<b>+'+D.rageDmg+' damage</b> on Strength attacks (added for you). <b>Advantage</b> on Strength checks and saves. <b>Resistance</b> to bludgeoning, piercing and slashing. <b>No spells, no concentration.</b> '+(D.barbEd === 2014 ? 'Lasts 1 minute; ends early if you haven’t attacked or taken damage since your last turn.' : 'Ends early if you don’t attack, take damage or keep it going with a bonus action each turn.')
          +(D.frenzy14 ? ' <b>Frenzy:</b> tap 😤 Frenzy for a bonus-action melee attack each turn; one level of exhaustion when the rage ends.' : D.berserker ? ' <b>Frenzy:</b> attack recklessly and your first hit each turn adds '+D.rageDmg+'d6.' : ''),
        noSpells:'You can’t cast spells while raging.',
        start: () => { if (!S.conc) return ''; const c = S.conc; S.conc = null; return 'Your concentration on '+esc(c)+' ends.'; },
        // the rage ends (End rage): a 2014 frenzy ends with it and costs one level of exhaustion (§12b S.exh, at most 6)
        end: () => { if (!S.active.frenzy) return ''; const a = Object.assign({}, S.active); delete a.frenzy; S.active = a; S.exh = Math.min(6, (+S.exh || 0) + 1);
          return '<b>Frenzy</b> is over: one level of exhaustion (now '+S.exh+'). A long rest takes one off.'; } } }],
    // Rage damage on Strength attacks while raging (added automatically); Frenzy on a reckless (advantage) attack; Divine
    // Fury (Zealot, both editions) on the first hit of your turn, whatever ability it uses (#1250)
    riders: (w, c) => {
      if (!S.active.rage || w.spell) return [];
      const half = Math.floor(D.barbarian / 2), fury = D.zealot ? [{ key:'fury', label:'Divine Fury', emoji:'⚡', dice:'1d6', flat:half, type:'Necrotic or radiant', once:'turn', auto:true, mine:true,
        note:'While raging, the first creature you hit on each of your turns takes 1d6+'+half+' more, necrotic or radiant'+(D.barbEd === 2014 ? ' (the type you chose for this feature).' : ': you choose.') }] : [];
      if (w.a !== 'str') return fury;
      return [...fury, { key:'rage', label:'Rage', emoji:'🔥', flat:D.rageDmg, auto:true, note:'+'+D.rageDmg+' on Strength attacks while raging.' },
        // (the 2024 Frenzy; the 2014 one is the bonus-action attack above, no extra dice)
        D.berserker && !D.frenzy14 && c.mode === 'adv' && { key:'frenzy', label:'Frenzy', emoji:'😤', dice:D.rageDmg+'d6', type:w.dmgType, once:'turn', auto:true, mine:true, note:'You attacked recklessly while raging: the first target you hit this turn takes '+D.rageDmg+'d6 more.' }];
    },
    // a reminder on Strength checks while raging
    // and Danger Sense (Barbarian 2) on a Dexterity save (AppTester-04 check, 8 Nov: it was nowhere on the sheet)
    checkRows: k => [S.active.rage && /^(Strength|Athletics)/.test(k.label) && optRow('🔥 Raging', [['', 'Advantage on Strength checks and saves: roll with advantage.']]),
      D.barbarian >= 2 && k.label === 'Dexterity save' && optRow('🪓 Danger Sense', [['', 'Advantage if it’s against an effect you can see (a trap, a spell), unless you’re blinded, deafened or incapacitated.']])].filter(Boolean),
    // Reckless Attack (Barbarian 2): on your first attack of a turn you can go reckless: advantage on attack rolls that
    // use Strength with melee weapons this turn, and attacks against you have advantage until your next turn. Same in
    // both editions. An on/off state (S.active.reckless, no uses): switched on from the attack setup, shown as a strip
    // on the Combat tab with its End button, and cleared by a rest. Applies to Strength melee attacks only.
    advNote: w => D.reckless && !S.active.reckless && recklessOK(w) ? 'Reckless Attack (enemies get advantage on you until your next turn)' : '',
    advNow: w => D.reckless && S.active.reckless && recklessOK(w) ? '💢 Reckless Attack' : '',
    setupRows: w => D.reckless && !S.active.reckless && recklessOK(w) ? [[ob('activeon','💢 Go reckless',' data-k="reckless" data-w="'+esc(w.name)+'"'),
      '<b>Reckless Attack</b>: advantage on your Strength melee attacks this turn, but attacks against you have advantage until your next turn.']] : [],
    actives: D => [D.reckless && { key:'reckless', chip:'💢 Reckless', off:'End',
      desc:'<b>Advantage</b> on your Strength melee attacks this turn. <b>Attacks against you have advantage</b> until the start of your next turn: end it then.' },
      // (no off button: a frenzy lasts the rage and ends with it, End rage, which adds its exhaustion; review #1)
      D.frenzy14 && { key:'frenzy', chip:'😤 Frenzy',
        desc:'Each turn: <b>one melee weapon attack as a bonus action</b>. When the rage ends: <b>one level of exhaustion</b> (added when you tap End rage).' }],
    // on the hit step: a reminder that the price is paid (no number: the advantage was the roll's mode); only from
    // Barbarian 2, so a state left on after a lost level gives nothing
    hitRiders: (w, c) => D.reckless && S.active.reckless && recklessOK(w) ? [{ key:'reckless', label:'Reckless Attack', emoji:'💢', auto:true, info:true, after:'Attacks against you have advantage until your next turn.',
      note:'You went reckless: this attack is rolled with advantage.' }] : [],
    // Path of Wild Magic's own uses, counted by D&D Beyond (their maximum and uses stay D&D Beyond's): the module only
    // adds the icon and a short note in its own words. Names matched loosely (not yet seen in real data).
    autos: {
      'Magic Awareness': () => ({ emoji:'🔍', terms:['Magic Awareness'],
        desc:'Action: until the end of your next turn you know where any spell or magic item within 18 m is (not behind total cover), and a spell’s school. Back on a long rest.' }),
      'Bolstering Magic(:.*)?': () => ({ emoji:'✨', terms:['Bolstering Magic'],
        desc:'Action: touch a creature (you too) and pick one: for 10 minutes it adds a d3 to its attack rolls and ability checks, or it rolls a d3 and gets back one spell slot of that level or lower. Back on a long rest.' })
    },
    longRestNote: 'all Rages come back'
  },
  Monk: {
    subs: ['Open Hand'],   // subclasses with their own tracking (subclassNote, §11); others show as text
    // Focus Points, martial arts die (d6 → d12), save DC, Open Hand subclass, Wholeness of Body, Uncanny Metabolism
    // 2014 rules: Ki Points (same pool, other name and texts), d4 → d10 Martial Arts, Wholeness of Body heals 3 × level
    derive: x => { const m = x.lvl('Monk'), ed = x.ed('Monk'), f = x.act('Focus Points') || x.act('Ki Points') || x.actRe(/^(Focus|Ki)( Points)?$/i), wb = x.act('Wholeness of Body'), um = x.act('Uncanny Metabolism');
      return { monk: m, monkEd: ed, attacksPerAction: m >= 5 ? 2 : 1, focusDC: 8 + x.pb + x.mod.wis, openHand: x.c.classes.some(c => c.name === 'Monk' && /Open Hand/.test(c.sub || '')),
        maDie: 'd'+MA_DIE(m, ed), focusName: ed === 2014 ? 'Ki Points' : 'Focus Points', focusAct: f ? f.name : (ed === 2014 ? 'Ki Points' : 'Focus Points'),
        focus: { max: (f && f.max) || m, used: f ? f.used : 0 },
        wholeness: wb && wb.max ? { max: wb.max, used: wb.used } : (wb ? { max: Math.max(1, x.mod.wis), used: wb.used } : null),
        metabolism: um ? { max: um.max || 1, used: um.used } : null }; },
    // Focus Points with Flurry / Patient Defense / Step of the Wind buttons, then the two once-per-rest heals
    resources: D => { const old = D.monkEd === 2014, flurry = !old && D.monk >= 10 ? 3 : 2;
      return [{ key:'focus', name:D.focusName, emoji:'☯️', max:D.focus.max, used:D.focus.used, short:'all', unit: old ? ['Ki Point','Ki Points'] : ['Focus Point','Focus Points'], ddb:'Actions → '+D.focusAct,
      terms:['Focus Points','Ki Points','Ki',D.focusAct,'Monk’s Focus','Flurry of Blows','Patient Defense','Step of the Wind','Stunning Strike'],
      desc:'Fuel for Monk techniques (bonus actions). Stunning Strike costs 1 on a hit. All back on a short rest.',
      buttons:[
        { label:'👊 Flurry', n:1, title:'Flurry of Blows', tip:'Bonus action: '+(flurry === 3 ? 'three' : 'two')+' unarmed strikes', attacks:{ w:'Unarmed Strike', n: flurry } },
        { label:'🛡️ Patient', n:1, title:'Patient Defense', note: old ? 'Bonus action: take the Dodge action.' : 'Bonus action: Disengage <b>and</b> Dodge until the start of your next turn. (Free version, no Focus: Disengage only.)' },
        { label:'💨 Step', n:1, title:'Step of the Wind', note: old ? 'Bonus action: Disengage <b>or</b> Dash, and your jump distance doubles this turn.' : 'Bonus action: Disengage <b>and</b> Dash, and your jump distance doubles this turn. (Free version, no Focus: Dash only.)' } ] },
      D.wholeness && (old
        ? { key:'wholeness', name:'Wholeness of Body', emoji:'💚', max:D.wholeness.max, used:D.wholeness.used, short:0, unit:['use','uses'], terms:['Wholeness of Body'], ddb:'Actions → Wholeness of Body',
            desc:'Action: heal yourself '+(3*D.monk)+' Hit Points (three times your Monk level). Once per long rest.',
            buttons:[{ label:'💚 Heal', n:1, title:'Wholeness of Body', heal:3*D.monk, note:'You heal yourself.' }] }
        : { key:'wholeness', name:'Wholeness of Body', emoji:'💚', max:D.wholeness.max, used:D.wholeness.used, short:0, unit:['use','uses'], terms:['Wholeness of Body'], ddb:'Actions → Wholeness of Body',
        desc:'Bonus action: heal yourself 1'+D.maDie+(D.mod.wis > 0 ? D.sgn(D.mod.wis) : '')+'. Back on a long rest.',
        buttons:[{ label:'💚 Heal', n:1, title:'Wholeness of Body', healRoll:'1'+D.maDie+(D.mod.wis > 0 ? D.sgn(D.mod.wis) : '') }] }),
      D.metabolism && { key:'metabolism', name:'Uncanny Metabolism', emoji:'🍃', max:D.metabolism.max, used:D.metabolism.used, short:0, unit:['use','uses'], terms:['Uncanny Metabolism'], ddb:'Actions → Uncanny Metabolism',
        desc:'When you roll Initiative: all Focus Points back, and heal 1'+D.maDie+D.sgn(D.monk)+'. Once per long rest.',
        buttons:[{ label:'🍃 Use', n:1, title:'Uncanny Metabolism', restore:'focus', healRoll:'1'+D.maDie+D.sgn(D.monk), note:'All your Focus Points are back.' }] }]; },
    // Stunning Strike (Monk 5+) on a melee monk-weapon hit; Open Hand Technique on Flurry of Blows hits
    riders: (w, c) => {
      if (w.spell || w.ranged || !w.monkWeapon) return [];
      // (once a turn on 2024 rules only: 2014's Stunning Strike can follow every hit, a ki point each; #392)
      return [D.monk >= 5 && { key:'stun', label:'Stunning Strike', emoji:'⚡', cost:{ key:'focus', n:1 }, once: D.monkEd === 2014 ? undefined : 'turn', after:'DC '+D.focusDC+' Constitution save',
          note: D.monkEd === 2014 ? 'Target makes a <b>DC '+D.focusDC+' CON save</b> or is Stunned until the end of your next turn.'
            : 'Target makes a <b>DC '+D.focusDC+' CON save</b> or is Stunned until the start of your next turn. On a success: speed halved, and the next attack against it has advantage.' },
        D.openHand && c.o.label === 'Flurry of Blows' && { key:'openhand', label:'Open Hand Technique', emoji:'🖐️', once:'hit', after:'push, topple or no reactions',
          note: D.monkEd === 2014 ? 'Pick one: <b>Prone</b> (DEX save DC '+D.focusDC+'), <b>Push</b> 4.5 m (STR save DC '+D.focusDC+'), or <b>no reactions</b> until the end of your next turn.'
            : 'Pick one: <b>Addle</b> (no reactions until its next turn), <b>Push</b> (STR save DC '+D.focusDC+' or pushed 4.5 m), or <b>Topple</b> (DEX save DC '+D.focusDC+' or Prone).' }];
    }
  },
  Paladin: {
    subs: ['Devotion'],   // subclasses with their own tracking (subclassNote, §11); others show as text
    // Lay on Hands pool (5 × level), Channel Divinity, Sacred Weapon bonus (CHA, at least 1), Devotion subclass
    derive: x => { const p = x.lvl('Paladin'), l = x.act('Lay On Hands: Healing Pool') || x.act('Lay on Hands') || x.actRe(/^Lay on Hands/i), cd = x.act('Channel Divinity');
      return { paladin: p, palEd: x.ed('Paladin'), attacksPerAction: p >= 5 ? 2 : 1, loh: { max: (l && l.max) || 5*p, used: l ? l.used : 0 },
        channel: cd ? { max: cd.max, used: cd.used } : null, sacredBonus: Math.max(1, x.mod.cha),
        devotion: x.c.classes.some(c => c.name === 'Paladin' && /Devotion/.test(c.sub || '')),
        // Divine Smite: a spell on 2024 rules, a class feature on 2014 (D&D Beyond lists no spell then; #392)
        smite: (x.c.spells || []).some(s => s.name === 'Divine Smite') || x.c.classes.some(c => c.name === 'Paladin' && (c.features || []).some(f => f.name === 'Divine Smite')) }; },
    // Lay on Hands as a pool; Channel Divinity with Sacred Weapon (Devotion) and Divine Sense buttons.
    // 2014 rules: Channel Divinity comes all back on a short rest, and Divine Sense is its own feature (1 + CHA uses
    // a long rest), so it isn't claimed here and becomes an automatic counter.
    resources: D => [{ key:'loh', name:'Lay on Hands', emoji:'🙌', pool:true, max:D.loh.max, used:D.loh.used, short:0, unit:['point','points'], ddb:'Actions → Lay On Hands: Healing Pool',
      terms:['Lay on Hands','Lay On Hands','Lay On Hands: Healing Pool','Lay On Hands: Heal'],
      desc: D.palEd === 2014 ? 'Action: touch a creature and restore Hit Points from this pool. 5 points also cure one disease or neutralise one poison. Refills on a long rest.'
        : 'Bonus action: touch a creature and restore Hit Points from this pool. 5 points also end the Poisoned condition. Refills on a long rest.',
      buttons:[{ label:'🙌 Heal me 5', n:5, title:'Lay on Hands', heal:5, note:'You restore 5 Hit Points to yourself.' }] },
      D.channel && D.channel.max && { key:'cd', name:'Channel Divinity', emoji:'✨', max:D.channel.max, used:D.channel.used, short: D.palEd === 2014 ? 'all' : 1, unit:['use','uses'],
        terms: D.palEd === 2014 ? ['Channel Divinity','Sacred Weapon'] : ['Channel Divinity','Sacred Weapon','Divine Sense'], ddb:'Actions → Channel Divinity',
        desc:(D.palEd === 2014 ? 'All back on a short or long rest.' : 'One use back on a short rest, all on a long rest.')+(D.devotion ? ' Sacred Weapon: +'+D.sacredBonus+' to hit with a melee weapon for '+(D.palEd === 2014 ? '1 minute.' : '10 minutes.') : ''),
        buttons:[D.devotion && { label:'⚔️ Sacred Weapon', n:1, title:'Sacred Weapon', activate:'sacred',
            // (2014: an action, 1 minute; 2024: part of the Attack action, 10 minutes, and its damage can be radiant; #392)
            note: D.palEd === 2014 ? 'Action: your weapon shines (bright light 6 m) and you add <b>+'+D.sacredBonus+'</b> to its attack rolls for 1 minute. The sheet adds it for you.'
              : 'As part of the Attack action: your melee weapon shines (bright light 6 m) and you add <b>+'+D.sacredBonus+'</b> to its attack rolls for 10 minutes. Its damage can be radiant. The sheet adds it for you.' },
          D.palEd !== 2014 && { label:'👁️ Divine Sense', n:1, title:'Divine Sense', note:'Bonus action: for 10 minutes you know the location of any Celestial, Fiend or Undead within 18 m, and of any consecrated or desecrated place.' }].filter(Boolean) }],
    // on/off states this class can have (shown as a strip on the Combat tab while on)
    actives: D => [D.devotion && { key:'sacred', chip:'⚔️ Sacred Weapon', off:'End', desc:'<b>+'+D.sacredBonus+'</b> to hit with your melee weapon (added for you). '+(D.palEd === 2014 ? '1 minute' : '10 minutes')+'; ends if you drop the weapon.' }],
    // Sacred Weapon: +CHA to hit with melee weapons while it is on (only for a Devotion paladin: a state left on after a
    // re-sync that changed the subclass adds nothing)
    hitRiders: (w, c) => D.devotion && S.active.sacred && !w.spell && !w.ranged ? [{ key:'sacred', label:'Sacred Weapon', emoji:'⚔️', flat:D.sacredBonus, auto:true, note:'+'+D.sacredBonus+' (your CHA) while your weapon shines.' }] : [],
    // Divine Smite on a melee weapon hit: one option per slot level with a slot left (2d8 + 1d8 per level above 1st), and
    // one for a Pact Magic slot (#392: any spell slot may pay for it, both editions). 2024: a spell, a bonus action, once a
    // turn. 2014: a class feature, no once-a-turn limit, at most 5d8 (a 4th-level slot or higher).
    // From Paladin 11 every melee hit adds 1d8 radiant by itself: Improved Divine Smite (2014, weapons), Radiant Strikes
    // (2024, Unarmed Strikes too) (#1250)
    riders: (w, c) => {
      if (w.spell || w.ranged) return [];
      const old = D.palEd === 2014, name = old ? 'Improved Divine Smite' : 'Radiant Strikes';
      const every = D.paladin >= 11 && !(old && w.unarmed) ? [{ key:'radiant', label:name, emoji:'☀️', dice:'1d8', type:'Radiant', auto:true, note:'Every hit with a melee weapon'+(old ? '' : ' or an Unarmed Strike')+' deals 1d8 more.' }] : [];
      if (!D.smite) return every;
      const dice = lv => Math.min(1 + lv, old ? 5 : 99)+'d8';
      return every.concat(RES.filter(r => r.spell && !r.freeOf && r.max - S[r.key] > 0).map(r => { const pact = r.key === 'pact';
        return { key: pact ? 'smitepact' : 'smite'+r.slotLevel, group:'smite', once: old ? undefined : 'turn',
          label:'Divine Smite ('+(pact ? 'Pact Magic, ' : '')+'lvl '+r.slotLevel+')', short:'Smite '+(pact ? 'pact ' : '')+'lvl '+r.slotLevel, emoji:'✨', dice: dice(r.slotLevel), type:'Radiant', cost:{ key:r.key, n:1 },
          note:(old ? 'Right after the hit: spend a ' : 'Bonus action, right after the hit: spend a ')+(pact ? 'Pact Magic slot (level '+r.slotLevel+')' : 'level '+r.slotLevel+' slot')+'. +1d8 more against Fiends and Undead.' }; }));
    },
    longRestNote: 'Lay on Hands refills'
  },
  Ranger: {
    subs: ['Hunter'],   // subclasses with their own tracking (subclassNote, §11); others show as text
    // Extra Attack at 5, Colossus Slayer, free Hunter's Mark casts
    derive: x => { const r = x.lvl('Ranger'), hm = x.act('Hunter’s Mark') || x.act("Hunter's Mark");
      return { ranger: r, attacksPerAction: r >= 5 ? 2 : 1, colossus: !!x.act('Colossus Slayer'), feyWanderer: r >= 3 && x.c.classes.some(c => c.name === 'Ranger' && /Fey Wanderer/.test(c.sub || '')), hmFree: hm ? { max: hm.max, used: hm.used } : null }; },
    // free Hunter's Mark casts, as a spell resource tied to that spell
    resources: D => { const sp = (DATA.spells||[]).find(s => /^Hunter.s Mark$/.test(s.name));
      return [D.hmFree && D.hmFree.max && { key:'hmfree', name:'Hunter’s Mark (free casts)', emoji:'🎯', spell:true, freeOf: sp ? sp.name : 'Hunter’s Mark', max:D.hmFree.max, used:D.hmFree.used,
        short:0, unit:['free cast','free casts'], terms:['Hunter’s Mark',"Hunter's Mark"], ddb:'Actions → Hunter’s Mark' }]; },
    // Hunter's Mark (added when concentrating on it), Colossus Slayer and Dreadful Strikes (Fey Wanderer, #1250) on weapon hits
    riders: (w, c) => {
      if (w.spell) return [];
      const marked = /^Hunter.s Mark$/.test(S.conc || '');
      return [{ key:'hm', label:'Hunter’s Mark', emoji:'🎯', dice:'1d6', type:'Force', auto: marked, note: marked ? 'Added: you’re concentrating on Hunter’s Mark. Only against the marked creature.' : 'Only against a creature you’ve marked (cast it as a bonus action first).' },
        D.colossus && { key:'colossus', label:'Colossus Slayer', emoji:'🗿', dice:'1d8', type:w.dmgType, once:'turn', note:'If the target is already missing any of its Hit Points.' },
        D.feyWanderer && !w.unarmed && { key:'dreadful', label:'Dreadful Strikes', emoji:'👁️', dice: D.ranger >= 11 ? '1d6' : '1d4', type:'Psychic', once:'turn', auto:true, note:'Once a turn, a hit with a weapon deals this much more. A second creature hit in the same turn takes it too: add it there with a tap.' }];
    }
  },
  // ---- Spellcasters (2024 and 2014 rules; D&D Beyond names matched loosely, see the note at the top) ----
  Cleric: {
    subs: [],   // domain options show as Channel Divinity buttons when D&D Beyond lists them ("Channel Divinity: …")
    // Channel Divinity uses (D&D Beyond's, else by level), the domain's own options, Turn Undead DC, Divine Spark dice
    derive: x => { const c = x.lvl('Cleric'), ed = x.ed('Cleric'), cd = x.act('Channel Divinity') || x.actRe(/^Channel Divinity(?!:)/i);
      // the domain's options and the core ones D&D Beyond lists as their own actions ("Channel Divinity: Turn Undead")
      const opts = x.c.actions.filter(a => /^Channel Divinity:\s*/i.test(a.name)).map(a => ({ name: a.name, title: a.name.replace(/^Channel Divinity:\s*/i, ''), text: a.text }));
      return { cleric: c, clericEd: ed, clericDC: 8 + x.pb + x.mod.wis,
        clericCD: c >= 2 ? { max: (cd && cd.max) || (ed === 2014 ? (c >= 18 ? 3 : c >= 6 ? 2 : 1) : (c >= 18 ? 4 : c >= 6 ? 3 : 2)), used: cd ? cd.used : 0, name: cd ? cd.name : 'Channel Divinity', opts } : null,
        sparkDice: (c >= 18 ? 4 : c >= 13 ? 3 : c >= 7 ? 2 : 1)+'d8',
        // 2014 Destroy Undead (Cleric 5+): Undead up to this challenge rating are destroyed when turned
        destroyCR: ed === 2014 && c >= 5 ? (c >= 17 ? '4' : c >= 14 ? '3' : c >= 11 ? '2' : c >= 8 ? '1' : '½') : null }; },
    // Channel Divinity: one use back on a short rest (2024) or all of them (2014), with Turn Undead, Divine Spark
    // (2024) and the domain's options as buttons. A Paladin's module already tracks Channel Divinity: then it's that one.
    resources: D => { if (!D.clericCD || D.paladin) return [];
      const ed = D.clericEd, core = /^(Turn Undead|Divine Spark|Destroy Undead)$/i;
      return [{ key:'ccd', name:'Channel Divinity', emoji:'✨', max:D.clericCD.max, used:D.clericCD.used, short: ed === 2014 ? 'all' : 1, unit:['use','uses'],
        terms:['Channel Divinity', D.clericCD.name, 'Turn Undead', 'Divine Spark'].concat(D.clericCD.opts.map(o => o.name)), ddb:'Actions → Channel Divinity',
        desc: ed === 2014 ? 'Fuel for Turn Undead and your domain’s Channel Divinity. All back on a short or long rest.'
          : 'Fuel for Turn Undead, Divine Spark and your domain’s Channel Divinity. One use back on a short rest, all on a long rest.',
        buttons: [{ label:'☀️ Turn Undead', n:1, title:'Turn Undead', note: ed === 2014
            ? 'Action: each Undead within 9 m that can see or hear you makes a <b>DC '+D.clericDC+' WIS save</b> or is turned for 1 minute (or until it takes damage).'+(D.destroyCR ? ' Undead of challenge rating '+D.destroyCR+' or lower that fail are destroyed (Destroy Undead).' : '')
            : 'Magic action: each Undead of your choice within 9 m makes a <b>DC '+D.clericDC+' WIS save</b> or is Frightened and Incapacitated for 1 minute (ends early if it takes damage).' },
          ed !== 2014 && { label:'✨ Divine Spark', n:1, title:'Divine Spark', note:'Magic action: point your holy symbol at a creature within 9 m and roll <b>'+D.sparkDice+D.sgn(D.mod.wis)+'</b>. Heal it that much, or it makes a <b>DC '+D.clericDC+' CON save</b> and takes that much Necrotic or Radiant damage (half on a success).' }]
          .concat(D.clericCD.opts.filter(o => !core.test(o.title)).map(o => ({ label:'✨ '+o.title, n:1, title:o.title, note: plainEsc(o.text) })))
          .filter(Boolean) }]; },
    // Divine Strike (2024: Cleric 7 for who picked it; 2014: some domains from 8) or Tasha's Blessed Strikes (2014 rules): offered,
    // not added, because the choice can't be read for sure (#1250). One key: a sheet that lists two of them offers one
    riders: w => {
      const old = D.clericEd === 2014, k = classOf('Cleric'), has = n => (k.features || []).some(f => f.name === n), up = D.cleric >= 14 ? '2d8' : '1d8';
      const x = (label, dice, type, note) => [{ key:'strike', label, emoji:'☀️', dice, type, once:'turn', note }];
      if (!old) return D.cleric >= 7 && !w.spell && !w.unarmed && strikePick('Divine Strike') ? x('Divine Strike', up, 'Necrotic or radiant', 'If you chose Divine Strike: once on each of your turns, a hit with a weapon deals '+up+' more. You choose the type.') : [];
      if (D.cleric < 8) return [];
      if (has('Blessed Strikes')) { const sp = w.spell && spellBy(w.name); return !w.spell || (sp && !sp.level) ? x('Blessed Strikes', '1d8', 'Radiant', 'Once until your next turn starts, a hit with a weapon or a cantrip deals 1d8 more.') : []; }
      const dom = Object.keys(DOMAIN_STRIKE).find(d => new RegExp(d).test(k.sub || ''));
      return has('Divine Strike') && !w.spell ? x('Divine Strike', up, dom ? DOMAIN_STRIKE[dom] : /War/.test(k.sub || '') ? w.dmgType : '', 'Once on each of your turns, a hit with a weapon deals '+up+' more.') : [];
    },
    longRestNote: 'all Channel Divinity uses come back'
  },
  Druid: {
    subs: ['Land'],   // Circle of the Land: Natural Recovery
    // Wild Shape uses (D&D Beyond's, else by level), Circle of the Land, Natural Recovery
    derive: x => { const d = x.lvl('Druid'), ed = x.ed('Druid'), ws = x.act('Wild Shape') || x.actRe(/^Wild Shape(?!:)/i), k = x.c.classes.find(c => c.name === 'Druid'),
        land = /Land/.test(k && k.sub || ''), nr = x.actRe(/^Natural Recovery/i);
      // the beasts Wild Shape allows (both editions' Beast Shapes tables): CR 1/4 at Druid 2 (2014: no flying or swimming
      // speed; 2024: no flying), CR 1/2 at 4 (no flying), CR 1 at 8. Circle of the Moon: CR 1 from 2, a third of the Druid
      // level (rounded down) from 6. AppTester-04 check, 8 Nov: the limits weren't said anywhere.
      const moon = /Moon/.test(k && k.sub || ''), cr = moon ? (d >= 6 ? Math.floor(d / 3) : 1) : d >= 8 ? 1 : d >= 4 ? 0.5 : 0.25;
      return { druid: d, druidEd: ed,
        wildShape: d >= 2 ? { max: (ws && ws.max) || (ed === 2014 ? 2 : d >= 17 ? 4 : d >= 6 ? 3 : 2), used: ws ? ws.used : 0, name: ws ? ws.name : 'Wild Shape',
          cr, fly: d >= 8, swim: ed !== 2014 || d >= 4 } : null,
        // Natural Recovery: Circle of the Land, Druid 6 (2024) or 2 (2014); slot levels up to half the Druid level
        natRec: land && (d >= (ed === 2014 ? 2 : 6) || nr) ? { max: (nr && nr.max) || 1, used: nr ? nr.used : 0, name: nr ? nr.name : 'Natural Recovery', budget: Math.ceil(d/2) } : null }; },
    // Wild Shape with the beast-form switch (and Wild Companion in 2024); Natural Recovery opens the slot picker
    resources: D => [D.wildShape && { key:'wild', name:'Wild Shape', emoji:'🐾', max:D.wildShape.max, used:D.wildShape.used, short: D.druidEd === 2014 ? 'all' : 1, unit:['use','uses'],
        terms:['Wild Shape', D.wildShape.name, 'Wild Companion'], ddb:'Actions → Wild Shape',
        desc: (D.druidEd === 2014 ? 'Action: become a beast you have seen, for up to '+Math.floor(D.druid/2)+' hours. All back on a short or long rest.'
          : 'Bonus action: become a beast you know, for up to '+Math.floor(D.druid/2)+' hours. One use back on a short rest, all on a long rest.')
          + ' Beasts up to CR '+crText(D.wildShape.cr)+(D.wildShape.fly ? '.' : D.wildShape.swim ? ', none with a flying speed.' : ', none with a flying or swimming speed.'),
        toggle:{ on:'🐾 Wild Shape', off:'Back to normal', onChip:'🐾 In beast form',
          onDesc: D.druidEd === 2014
            ? 'You use the beast’s game statistics and <b>its Hit Points</b>; at 0 you change back and any extra damage carries over to you. You keep your Intelligence, Wisdom and Charisma. <b>No spells</b> (concentration you already had goes on).'
            : 'You use the beast’s statistics, keep your own Hit Points and gain <b>'+D.druid+' Temporary HP</b>. You keep your Intelligence, Wisdom and Charisma. <b>No spells</b> (concentration you already had goes on).',
          noSpells:'You can’t cast spells in beast form.' },
        buttons: D.druidEd === 2014 ? undefined : [{ label:'🦉 Wild Companion', n:1, title:'Wild Companion', note:'Magic action: cast <b>Find Familiar</b> without material components. The familiar is a Fey and vanishes after '+Math.floor(D.druid/2)+' hours.' }] },
      D.natRec && { key:'natrec', name:'Natural Recovery', emoji:'🌿', max:D.natRec.max, used:D.natRec.used, short:0, unit:['use','uses'], terms:['Natural Recovery', D.natRec.name], ddb:'Actions → Natural Recovery',
        desc:'During a short rest, get back spent spell slots with a combined level of up to '+D.natRec.budget+' (none of 6th level or higher). Once per long rest.',
        buttons:[{ label:'🌿 Recover slots', n:1, title:'Natural Recovery', recover:{ budget:D.natRec.budget, maxLevel:5 }, note:'Pick the slots to get back: up to <b>'+D.natRec.budget+' slot levels</b> in all, none of 6th level or higher.' }] }],
    // Primal Strike (2024, Druid 7, for who picked it over Potent Spellcasting): offered, as the Cleric's Divine Strike (#1250)
    riders: w => { const up = D.druid >= 15 ? '2d8' : '1d8';
      return D.druidEd !== 2014 && D.druid >= 7 && !w.spell && !w.unarmed && strikePick('Primal Strike') ? [{ key:'primal', label:'Primal Strike', emoji:'🌿', dice:up, type:'Cold, fire, lightning or thunder', once:'turn',
        note:'If you chose Primal Strike: once on each of your turns, a hit with a weapon or a beast form’s attack deals '+up+' more. You choose the type.' }] : []; },
    longRestNote: 'all Wild Shape uses come back'
  },
  Sorcerer: {
    subs: ['Wild Magic'],   // Wild Magic: the surge check after a spell and Tides of Chaos
    // Sorcerer level and the Pact Magic slot level (a Sorcerer / Warlock can turn pact slots into points).
    // Wild Magic (subclass name, or its Wild Magic Surge feature): Tides of Chaos, one use, D&D Beyond's if it lists it.
    derive: x => { const w = x.lvl('Warlock'), k = x.c.classes.find(c => c.name === 'Sorcerer');
      const feats = (k && k.features) || [], wf = feats.find(f => /^Wild Magic Surge$/i.test(f.name));
      const wild = /Wild Magic/i.test(k && k.sub || '') || !!wf;
      const t = x.actRe(/^Tides of Chaos/i), s = x.lvl('Sorcerer');
      // surge: Controlled Chaos (Sorcerer 14, both editions): roll the d100 twice and pick. (The player's own table
      // rows live on their own device only: surgeStored, §2.)
      return { sorcerer: s, sorcEd: x.ed('Sorcerer'), pactLvl: w ? Math.min(5, Math.ceil(w/2)) : 0, wildMagic: wild,
        surge: wild ? { twice: s >= 14 || feats.some(f => f.name === 'Controlled Chaos') } : null,
        tides: wild ? { max: (t && t.max) || 1, used: t ? Math.min(t.used, t.max || 1) : 0, name: t ? t.name : 'Tides of Chaos' } : null }; },
    // Tides of Chaos: advantage on one d20 roll, picked before rolling. Back on a long rest, or when a Wild Magic Surge
    // happens (the surge flow, §8c, gives it back). 2024: while it's spent, your next Sorcerer spell cast with a slot
    // surges by itself; 2014: the DM may have you surge then.
    resources: D => [D.tides && { key:'tides', name:'Tides of Chaos', emoji:'🌊', max:D.tides.max, used:D.tides.used, short:0, unit:['use','uses'],
      terms:['Tides of Chaos', D.tides.name, 'Wild Magic Surge'], ddb:'Actions → '+D.tides.name,
      desc: D.sorcEd === 2014 ? 'Advantage on one attack roll, ability check or saving throw. Back on a long rest, or when you surge.'
        : 'Advantage on one <b>d20</b> roll. Back on a long rest, or when you surge. While it’s spent, your next Sorcerer spell with a slot surges by itself.',
      buttons:[{ label:'🌊 Use', n:1, title:'Tides of Chaos', note: D.sorcEd === 2014
        ? 'Roll your next attack roll, ability check or saving throw with <b>Advantage</b>. Until you get it back, the DM can have you surge right after you cast a Sorcerer spell with a slot (that gives it back).'
        : 'Roll your next <b>d20</b> roll with <b>Advantage</b>. The next Sorcerer spell you cast with a slot before a long rest surges by itself, and that gives Tides of Chaos back.' },
        // a surge check any time (§8c), not only from a spell card: the DM may call for one, or the player forgot to tap
        { label:'🌀 Surge check', n:0, title:'Wild Magic Surge', flow:'surge' }] }],
    // Wild Magic Surge: after a Sorcerer spell cast with a spell slot, the card offers the surge check (§8c surgeFlow)
    afterCast: (sp, r) => D.wildMagic && r && r.spell && !r.freeOf && sorcSpell(sp) ? { act:'surge', label:'🌀 Surge check', note:'<b>Wild Magic Surge</b>: roll to see if your magic runs wild.', own:true } : null,
    // D&D Beyond tracks these itself (maximum and uses); the module adds the pool, buttons and toggle
    autos: {
      // Sorcery Points as a pool, with Flexible Casting both ways: points → a slot (levels 1–5) and a slot → points
      'Font of Magic: Sorcery Points|Sorcery Points|Font of Magic': (D, ed, a, key) => {
        const cost = [0, 2, 3, 5, 6, 7], ord = n => n+(['th','st','nd','rd'][n] || 'th');
        return { label:'Sorcery Points', emoji:'🔮', pool:true, unit:['Sorcery Point','Sorcery Points'], terms:['Sorcery Points','Font of Magic','Flexible Casting'],
          desc:'Fuel for Metamagic, and Flexible Casting: turn points into a spell slot or a slot into points (bonus action). All back on a long rest.',
          buttons:[
            { label:'🪄 Create slot', title:'Create a spell slot', note:'Bonus action: spend Sorcery Points for a spell slot (gone at the end of a long rest).',
              choices:[1, 2, 3, 4, 5].map(l => ({ label: ord(l)+'-level slot for '+cost[l]+' points', make:{ from:key, cost:cost[l], to:'sl'+l } })) },
            { label:'🔁 Slot → points', title:'Convert a spell slot', note:'Spend a spell slot for as many Sorcery Points as its level.',
              choices:[1, 2, 3, 4, 5, 6, 7, 8, 9].map(l => ({ label: ord(l)+'-level slot → '+l+' points', make:{ from:'sl'+l, cost:1, to:key, n:l } }))
                .concat(D.pactLvl ? [{ label:'Pact Magic slot → '+D.pactLvl+' points', make:{ from:'pact', cost:1, to:key, n:D.pactLvl } }] : []) }] };
      },
      // Sorcerous Restoration (2024, Sorcerer 5): after a short rest, up to half your Sorcerer level in points
      'Sorcerous Restoration': D => ({ emoji:'🔄', buttons:[{ label:'🔄 Regain points', n:1, title:'Sorcerous Restoration', note:'At the end of a short rest.',
        gain:{ key: () => (RES.find(r => /Sorcery Points|^Font of Magic$/.test(r.name)) || {}).key, n: Math.floor(D.sorcerer/2) } }] }),
      // Innate Sorcery (2024): an on/off state for its minute
      'Innate Sorcery': () => ({ emoji:'✨', toggle:{ on:'✨ Innate Sorcery', off:'End', onChip:'✨ Innate Sorcery',
        onDesc:'For 1 minute: your Sorcerer spells’ <b>save DC is 1 higher</b>, and you have <b>advantage</b> on attack rolls with Sorcerer spells.' } })
    },
    longRestNote: 'all Sorcery Points come back; slots you created vanish'
  },
  Warlock: {
    subs: [],
    // Pact Magic slot count (for Magical Cunning) and the Mystic Arcanum levels from the class features
    derive: x => { const w = x.lvl('Warlock'), k = x.c.classes.find(c => c.name === 'Warlock');
      const arc = [...new Set(((k && k.features) || []).map(f => (String(f.name).match(/^Mystic Arcanum\b.*?(\d)/i) || [])[1]).filter(Boolean).map(Number))].filter(l => l >= 6 && l <= 9).sort();
      return { warlock: w, pactN: w >= 17 ? 4 : w >= 11 ? 3 : w >= 2 ? 2 : 1, arcanum: arc.length ? arc : [6, 7, 8, 9].filter(l => w >= 2*l - 1) }; },
    // Mystic Arcanum: one cast per long rest of each arcanum spell. D&D Beyond may already give the spell a limited
    // use (then it's an ordinary free cast, §2); otherwise one tracker per arcanum level, tied to the spell if known.
    resources: D => D.arcanum.map(l => { const sp = (DATA.spells||[]).find(s => s.level === l && (s.from === 'Warlock' || (s.alsoFrom||[]).includes('Warlock')));
      if (sp && sp.lu) return null;
      const name = 'Mystic Arcanum ('+l+'th level)';
      return sp ? { key:'sp_'+slug(sp.name), name: sp.name+' (Mystic Arcanum)', emoji:'📜', spell:true, freeOf: sp.name, max:1, used:0, short:0, unit:['free cast','free casts'], terms:[name], ddb:'Spells → '+sp.name }
        : { key:'arc'+l, name, label:'Arcanum '+l, emoji:'📜', max:1, used:0, short:0, unit:['cast','casts'], terms:[name], ddb:'Spells → Mystic Arcanum',
            desc:'Cast your '+l+'th-level arcanum spell once without a slot. Back on a long rest.' }; }),
    autos: {
      // Magical Cunning (2024, Warlock 2): a 1-minute rite, half your Pact Magic slots back (rounded up)
      'Magical Cunning': D => ({ emoji:'🌀', buttons:[{ label:'🌀 Regain slots', n:1, title:'Magical Cunning', note:'A 1-minute rite.', gain:{ key:'pact', n: Math.ceil(D.pactN/2) } }] })
    }
  },
  Wizard: {
    subs: [],
    // Arcane Recovery: D&D Beyond's limited use if it lists one, else once per long rest
    // Evoker (both editions): Potent Cantrip (a cantrip's save still does half, §8b spellEffect; 2024, SRD 5.2: a
    // cantrip's missed attack too, §8 the damage step; D.potent = the Wizard's edition, 0 without it) and Empowered
    // Evocation (INT added to one damage roll of a Wizard evocation spell, §8b spellGroups; the rider below for rays)
    derive: x => { const w = x.lvl('Wizard'), ar = x.actRe(/^Arcane Recovery/i), k = x.c.classes.find(c => c.name === 'Wizard'), has = n => ((k && k.features) || []).some(f => f.name === n);
      return { wizard: w, potent: has('Potent Cantrip') ? x.ed('Wizard') : 0, empEvo: has('Empowered Evocation'), arcRec: { max: (ar && ar.max) || 1, used: ar ? ar.used : 0, name: ar ? ar.name : 'Arcane Recovery', budget: Math.ceil(w/2) } }; },
    // Arcane Recovery opens the slot picker: slot levels up to half the Wizard level (rounded up), none of 6th or higher
    resources: D => [{ key:'arcrec', name:'Arcane Recovery', emoji:'📖', max:D.arcRec.max, used:D.arcRec.used, short:0, unit:['use','uses'],
      terms:['Arcane Recovery', D.arcRec.name], ddb:'Actions → Arcane Recovery',
      desc:'When you finish a short rest, get back spent spell slots with a combined level of up to '+D.arcRec.budget+' (none of 6th level or higher). Once per long rest.',
      buttons:[{ label:'📖 Recover slots', n:1, title:'Arcane Recovery', recover:{ budget:D.arcRec.budget, maxLevel:5 }, note:'Pick the slots to get back: up to <b>'+D.arcRec.budget+' slot levels</b> in all, none of 6th level or higher.' }] }],
    // Empowered Evocation on a spell attack with several rays (Scorching Ray): INT to one ray's damage, once per cast
    riders: (w, c) => { const sp = w.spell && D.empEvo && w.beams > 1 ? spellBy(w.name) : null;
      return sp && empEvo(sp) ? [{ key:'empevo', label:'Empowered Evocation', emoji:'📖', flat: D.mod.int, perCast: true, once: 'cast',
        note:'Add your Intelligence modifier ('+sgn(D.mod.int)+') to one damage roll of this spell.' }] : []; },
    longRestNote: 'you can change your prepared spells'
  },
  Bard: {
    subs: ['Lore'],   // College of Lore: Cutting Words
    // Bardic Inspiration die (d6 → d12, the same in both editions) and College of Lore. Uses: D&D Beyond counts them
    // (the automatic counter below); a sheet without that action gets its own tracker: Charisma modifier (at least 1),
    // all back on a short rest from Bard 5 (Font of Inspiration), else on a long rest.
    derive: x => { const b = x.lvl('Bard'), k = x.c.classes.find(c => c.name === 'Bard'), bi = x.c.actions.find(a => a.name === 'Bardic Inspiration' && (a.max || a.statUses || a.pbUses));
      return { bard: b, bardEd: x.ed('Bard'), biDie: 'd'+(b >= 15 ? 12 : b >= 10 ? 10 : b >= 5 ? 8 : 6), lore: /Lore/.test(k && k.sub || ''),
        biOwn: bi ? null : { max: Math.max(1, x.mod.cha), used: 0 } }; },
    resources: D => [D.biOwn && { key:'bi', name:'Bardic Inspiration', emoji:'🎵', max:D.biOwn.max, used:D.biOwn.used, short: D.bard >= 5 ? 'all' : 0, die:D.biDie,
      unit:['Bardic Inspiration','Bardic Inspiration uses'], terms:['Bardic Inspiration','Cutting Words'], ddb:'Actions → Bardic Inspiration',
      desc:'Give an ally a '+D.biDie+' to add to a roll. '+(D.bard >= 5 ? 'All back on a short or long rest (Font of Inspiration).' : 'All back on a long rest.'), buttons: bardButtons(D) }],
    autos: {
      // Bardic Inspiration (counted by D&D Beyond): give a die, and Cutting Words for College of Lore
      'Bardic Inspiration': D => ({ emoji:'🎵', die:D.biDie, terms:['Bardic Inspiration','Cutting Words'], buttons: bardButtons(D) })
    }
  },
  // ---- Species ----
  // Goliath: Large Form as an on/off tracker
  // ---- Divine Favor on 2024 rules: no concentration, so its cast (§8b castAt) switches a state on (#1250). The 2014 one goes by
  // concentration (CONC_HITS, §8), under the same key: never both ----
  'Divine Favor': {
    match: c => (c.spells || []).some(s => s.name === 'Divine Favor' && !s.conc),
    actives: () => [{ key:'favor', chip:'☀️ Divine Favor', off:'End', desc:'<b>+1d4</b> radiant on every hit with a weapon (added for you). Lasts 1 minute.' }],
    riders: w => S.active.favor && !w.spell && !w.unarmed ? [{ key:'favor', label:'Divine Favor', emoji:'☀️', dice:'1d4', type:'Radiant', auto:true, note:'Every hit with a weapon deals 1d4 more while Divine Favor lasts.' }] : []
  },
  Goliath: {
    match: d => /goliath/i.test(d.race && d.race.name || ''),
    derive: x => { const l = x.act('Activate Large Form'); return { largeForm: l ? { max: l.max || 1, used: l.used } : null }; },
    resources: D => [D.largeForm && { key:'large', name:'Large Form', emoji:'⛰️', max:D.largeForm.max, used:D.largeForm.used, short:0, unit:['Large Form','Large Form uses'],
      terms:['Large Form','Activate Large Form'], ddb:'Actions → Activate Large Form',
      desc:'Bonus action: become Large for 10 minutes. Advantage on Strength checks, +3 m speed. Once per long rest.',
      toggle:{ on:'⛰️ Grow', off:'Shrink back', onChip:'⛰️ Large Form', onDesc:'You’re <b>Large</b> for 10 minutes: <b>advantage on Strength checks</b> and <b>+3 m speed</b>.' } }],
    // a reminder on Strength checks while Large
    checkRows: k => S.active.large && / check$|^Athletics/.test(k.label) && /^(Strength|Athletics)/.test(k.label) ? [optRow('⛰️ Large Form', [['', 'Advantage on Strength checks: roll with advantage.']])] : []
  },
  // Halfling: Luck (reroll a natural 1 on a d20), read by the roll code as D.luck; Brave on every saving throw's sheet
  // (AppTester-04 check, 8 Nov: Brave was only a line on the Stats tab)
  Halfling: {
    match: d => /halfling/i.test(d.race && d.race.name || '') || ((d.race && d.race.traits) || []).some(t => t.name === 'Luck'),
    derive: () => ({ luck: true }),
    // (a sheet synced since #189 says Brave itself, from D&D Beyond's modifier: the 💡 line, edgeFor; this row only
    // stands in on older sheets)
    checkRows: k => / save$/.test(k.label) && !D.edgesKnown ? [optRow('🍀 Brave', [['', 'Advantage on this save if it’s against being frightened.']])] : []
  }
};
