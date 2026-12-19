/* ============================================================================
   §16 GLOSSARY — tappable terms and their bubbles
   Builds G, the glossary: every tappable term → [category, body, (unused), button html, footer]. Body markup is
   described at fmtTip(). Built in layers: rule basics, the pack's glossary, abilities, skills and the pack's
   proficiency notes (each overriding the one before), then spells and engine fallbacks that only fill gaps
   (header tiles, proficiencies, senses, actions, damage types, coins, tracked features).
   Defines: SKILL_INFO, G, G_OWN, GA (aliases), GKEYS/GRE (what linkify matches), CORE_PROF, linkify, decorate, fmtB, fmtTip,
   closeTip, toggleTip, coreTips / glossRefresh (the numbers from D written again after an equip or attune, #392). Uses D, DATA, RES, PACK (§02), spellTip (§08b), srcTag (§02), useBlock (§10), invBlock / itemTips (§11), condBlock (§12b), tabBarH (§15: the bottom tab bar, when the tabs sit there).
   Item tooltips (itemTips) go in last, after GKEYS, so item names are tappable on the Gear tab but never linked in prose.
   An item named like something G already explains (a Shield next to the Shield spell) keeps its own entry in ITEM_G
   (§11): toggleTip opens that one for an item's name (data-item) and G's everywhere else. Defines G_PACK too.
   Order: G is built at load, so it calls lrTerms/resTerm from §18e. They are function declarations (hoisted) and only
   touch G, D and RES, which already exist; anything they use must stay that way.
   ============================================================================ */

// ── Skills and abilities ───────────────────────────────────────────────────────────────────────────────────
// One plain line per skill: what it's for at the table.
const SKILL_INFO = {
  'Acrobatics': '{{plain:glossary.skills.acrobatics}}',
  'Animal Handling': '{{plain:glossary.skills.animalHandling}}',
  'Arcana': '{{plain:glossary.skills.arcana}}',
  'Athletics': '{{plain:glossary.skills.athletics}}',
  'Deception': '{{plain:glossary.skills.deception}}',
  'History': '{{plain:glossary.skills.history}}',
  'Insight': '{{plain:glossary.skills.insight}}',
  'Intimidation': '{{plain:glossary.skills.intimidation}}',
  'Investigation': '{{plain:glossary.skills.investigation}}',
  'Medicine': '{{plain:glossary.skills.medicine}}',
  'Nature': '{{plain:glossary.skills.nature}}',
  'Perception': '{{plain:glossary.skills.perception}}',
  'Performance': '{{plain:glossary.skills.performance}}',
  'Persuasion': '{{plain:glossary.skills.persuasion}}',
  'Religion': '{{plain:glossary.skills.religion}}',
  'Sleight of Hand': '{{plain:glossary.skills.sleightOfHand}}',
  'Stealth': '{{plain:glossary.skills.stealth}}',
  'Survival': '{{plain:glossary.skills.survival}}'
};
// Glossary entries for each skill: what it's for, your bonus and how it's made up, and a roll button.
function skillTips(){
  const out = {};
  D.skills.forEach(s => {
    const parts = s.exp ? abbr(s.a)+' {{plain:glossary.abilities.expertise mod='+sgn(D.mod[s.a])+' bonus='+sgn(2*D.pb)+'}}' : s.prof ? abbr(s.a)+' {{plain:glossary.abilities.proficiency mod='+sgn(D.mod[s.a])+' bonus='+sgn(D.pb)+'}}' : abbr(s.a)+' {{plain:glossary.abilities.notProficient mod='+sgn(D.mod[s.a])+'}}';
    out[s.name] = ['{{plain:glossary.abilities.skill ability='+ABIL_NAME[s.a]+'}}', '{{plain:glossary.abilities.yourBonus info='+(SKILL_INFO[s.name]||'') + ' bonus='+sgn(s.bonus)+' parts='+parts+'}}', null,
      '<button class="btn primary rollbtn" data-skill="'+esc(s.name)+'">{{glossary.abilities.roll bonus='+sgn(s.bonus)+'}}</button>'];
  });
  return out;
}

// Normalise curly apostrophes so proficiency names ("Thieves’ Tools") match glossary keys.
const profKey = s => String(s).replace(/[’']/g, "'");
// The pack's proficiency entries (armour, weapons, tools, languages). They are character advice, so they live in the
// pack; the engine's plain fallbacks for the rest are added further down.
const PROF_INFO = () => PACK.profInfo ? PACK.profInfo() : {};
// Glossary entries for each ability (keyed by its full name): score, modifier, save, the pack's line on what it does
// for this character, its skills, and Save / Check buttons.
function abilityTips(){
  const use = PACK.abilityUse ? PACK.abilityUse() : {};   // one line per ability: what it does for this character
  const out = {};
  ['str','dex','con','int','wis','cha'].forEach(a => {
    const save = D.saves.find(s=>s.a===a);
    const sk = D.skills.filter(s=>s.a===a).map(s=>s.name+' '+sgn(s.bonus)+(s.exp?' {{plain:glossary.abilities.expertise2}}':s.prof?' {{plain:glossary.abilities.proficient}}':''));
    out[ABIL_NAME[a]] = ['{{plain:glossary.abilities.abilityScore score='+D.score[a]+'}}',
      '{{plain:glossary.abilities.modifierSave mod='+sgn(D.mod[a])+' save='+sgn(save.bonus)+'}}'+(save.prof?' {{plain:glossary.abilities.proficient}}':'')+(use[a] ? '\n'+use[a] : '')
        + (sk.length ? '\n## 🎯 Skills\n'+sk.map(x=>'• '+x).join('\n') : ''),
      null,
      '<button class="btn rollbtn savebtn" data-save="'+a+'">{{glossary.abilities.save bonus='+sgn(save.bonus)+'}}</button> <button class="btn primary rollbtn" data-check="'+a+'">{{glossary.abilities.check mod='+sgn((D.checkBonus || D.mod)[a])+'}}</button>'];
  });
  return out;
}

// ── Building G ─────────────────────────────────────────────────────────────────────────────────────────────
// The glossary key for a damage type ("lightning" → "Lightning"); empty → "Damage".
const dmgTerm = t => { const k = String(t||'').trim(); return k ? k.charAt(0).toUpperCase() + k.slice(1).toLowerCase() : 'Damage'; };
// Rules every sheet needs, filled in with this character's numbers: rolling hit dice, Expertise, Proficient.
// They go into G first, so a pack's own entry of the same name replaces them.
function ruleTips(){
  const pb = D.pb, L = D.totalLevel, next = [[5,3],[9,4],[13,5],[17,6]].find(([lv]) => lv > L);
  return {
    'Action resources': ['{{plain:glossary.rules.actionResources.label}}', DB ? '{{plain:glossary.rules.actionResources.account}}' : '{{plain:glossary.rules.actionResources.device}}'],   // (the ? on that card, H13-9)
    'Rolling hit dice': ['{{plain:glossary.rules.rollingHitDice.label}}', '{{plain:glossary.rules.rollingHitDice.text con='+sgn(D.mod.con)+'}}'],
    'Expertise': ['{{plain:glossary.rules.expertise.label}}', '{{plain:glossary.rules.expertise.text pb='+(pb*2)+' pb2='+pb+'}}'
      + (D.skills.some(s => s.exp) ? '\n## 🎯 Yours\n'+D.skills.filter(s => s.exp).map(s => '• '+s.name+' '+sgn(s.bonus)).join('\n') : '')],
    'Proficient': ['{{plain:glossary.rules.proficient.label}}', '{{plain:glossary.rules.proficient.text pb='+pb+'}}'
      + '\n{{plain:glossary.rules.proficient.yourBonus pb='+pb+' level='+L+'}}' + (next ? '\n{{plain:glossary.rules.proficient.progression pb='+next[1]+' level='+next[0]+'}}' : '')]
  };
}
// G: every tappable term → [category, body, (unused, keep empty), button html, footer]. Later sources overwrite earlier ones here;
// everything added after this line only fills gaps (if (!G[k])).
const PACK_G = PACK.glossary ? PACK.glossary() : {};
const G = Object.assign({}, ruleTips(), PACK_G, abilityTips(), skillTips(), PROF_INFO());
// the pack's own terms (an item's entry there, like a pack's own oil, stays that item's tooltip on the Gear tab, §11 itemTips)
const G_PACK = new Set(Object.keys(PACK_G));
// every spell on the sheet: "3rd-level Evocation · Sorcerer" and its spell text
const SPELL_TIPS = new Set();
let SPART = null, SPART_W = null;
function loadSpellArt(){
  if (SPART || SPART_W || typeof fetch !== 'function') return SPART_W;
  return SPART_W = fetch('/art/tokens/spells/index.json').then(r => r.ok ? r.json() : null).catch(() => null)
    .then(j => { SPART = j && Array.isArray(j.ids) ? { v: String(j.v || ''), ids: new Set(j.ids) } : { v: '', ids: new Set() }; });
}
function spellArtOf(term){
  const slug = typeof term === 'string' ? term.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : '';
  if (!slug) return '';
  if (!SPART) { loadSpellArt(); return ''; }
  return SPART.ids.has(slug) ? '/art/tokens/spells/' + slug + '.webp?v=' + encodeURIComponent(SPART.v) : '';
}
(DATA.spells||[]).forEach(sp => { SPELL_TIPS.add(sp.name); if (!G[sp.name]) G[sp.name] = [(sp.level ? ORD(sp.level)+'-level ' : '')+(sp.school||'')+(sp.level ? '' : ' cantrip')+(sp.from && !/^(class|race|feat|item|background)$/.test(sp.from) ? ', from '+[sp.from].concat(sp.alsoFrom||[]).join(' / ') : ''), spellTip(sp)]; });
if (SPELL_TIPS.size) loadSpellArt();
// the header tiles (Armour, Speed, Initiative) open these in their drawers; a pack may write richer ones (coreTips(); force:
// written again from the new D, glossRefresh below)
function coreTips(force){
  if (force || !G['Armour Class']) { const ua = !D.armor && D.c.mods.some(m => m.type==='set' && m.sub==='unarmored-armor-class' && m.statId) ? D.c.mods.find(m => m.type==='set' && m.sub==='unarmored-armor-class' && m.statId) : null;
    G['Armour Class'] = ['{{plain:glossary.core.armourClass.label}}', '{{plain:glossary.core.armourClass.text ac='+D.ac+'}}'
      + (D.armor ? '\n• '+D.armor.name+' '+D.armor.ac + (D.armor.armorType===1 ? '\n{{plain:glossary.core.dex dex='+sgn(D.mod.dex)+'}}' : D.armor.armorType===2 ? '\n{{plain:glossary.core.dexMax2 dex='+sgn(Math.min(D.mod.dex,2))+'}}' : '')
        : ua ? '\n{{plain:glossary.core.exNoArmour dex='+sgn(D.mod.dex)+' ability='+ABIL[ua.statId-1].toUpperCase()+' mod='+sgn(D.mod[ABIL[ua.statId-1]])+'}}' : '\n{{plain:glossary.core.exNoArmour2 dex='+sgn(D.mod.dex)+'}}')
      + (D.shield ? '\n{{plain:glossary.core.shield ac='+(D.shield.ac||2)+'}}' : '')]; }
  if (force || !G['Speed']) G['Speed'] = ['{{plain:glossary.core.speed.label}}', '{{plain:glossary.core.speed.text m='+D.speedM+' ft='+D.speedFt+' squares='+(D.speedFt/5)+'}}'];
  if (force || !G['Initiative']) G['Initiative'] = ['{{plain:glossary.core.initiative.label}}', '{{plain:glossary.core.initiative.text initiative='+sgn(D.initiative)+'}} '+sgn(D.mod.dex)
    + (D.initNote ? D.initNote.split('; ').map(t => '\n• '+t).join('') : ''), null, '<span class="rollbtns">'+'<button class="btn primary rollbtn" data-act="rollinit">{{glossary.core.roll}}</button></span>'];
}
coreTips(false);
// After equipping or attuning (§11 addedChanged; #392: the tips kept the numbers of the page's load, an AC tip said 14
// with a shield on): the rule, ability and skill tips and the header tiles' tips are written again from D. The pack's
// own entries and anything else stay as they are. The tiles' tips a pack wrote stay the pack's.
function glossRefresh(){
  const rules = ruleTips(), own = Object.assign({}, abilityTips(), skillTips());
  Object.keys(rules).forEach(k => { if (!G_PACK.has(k) && !(k in own)) G[k] = rules[k]; });
  Object.assign(G, own);
  const tiles = ['Armour Class', 'Speed', 'Initiative'].filter(k => !G_PACK.has(k)), keep = {};
  ['Armour Class', 'Speed', 'Initiative'].forEach(k => { if (G_PACK.has(k)) keep[k] = G[k]; });
  if (tiles.length) { coreTips(true); Object.assign(G, keep); }
}
// Proficiencies and senses: a plain explanation for any the pack doesn't describe, so every character's taps work.
const CORE_PROF = new Set();   // proficiency terms added here: tappable in the Proficiencies card, never auto-linked in prose
(() => {
  // put(key, entry, prof): add an entry if missing; prof === false keeps it out of CORE_PROF (so it can link in prose)
  const pb = '+'+D.pb, put = (k, v, prof) => { if (!G[k]) { G[k] = v; if (prof !== false) CORE_PROF.add(k); } };
  const ARM = {
    'Light armour': ['{{plain:glossary.proficiencies.lightArmour.label}}', '{{plain:glossary.proficiencies.lightArmour.text}}'],
    'Medium armour': ['{{plain:glossary.proficiencies.mediumArmour.label}}', '{{plain:glossary.proficiencies.mediumArmour.text}}'],
    'Heavy armour': ['{{plain:glossary.proficiencies.heavyArmour.label}}', '{{plain:glossary.proficiencies.heavyArmour.text}}'],
    'Shields': ['{{plain:glossary.proficiencies.shields.label}}', '{{plain:glossary.proficiencies.shields.text}}']};
  const WPN = {
    'Simple weapons': ['{{plain:glossary.proficiencies.simpleWeapons.label}}', '{{plain:glossary.proficiencies.simpleWeapons.text pb='+pb+'}}'],
    'Martial weapons': ['{{plain:glossary.proficiencies.martialWeapons.label}}', '{{plain:glossary.proficiencies.martialWeapons.text pb='+pb+'}}']};
  const TOOL = {
    "Thieves' Tools": '{{plain:glossary.tools.thievesTools}}', "Herbalism Kit": '{{plain:glossary.tools.herbalismKit}}', "Alchemist's Supplies": '{{plain:glossary.tools.alchemistsSupplies}}',
    "Disguise Kit": '{{plain:glossary.tools.disguiseKit}}', "Forgery Kit": '{{plain:glossary.tools.forgeryKit}}', "Poisoner's Kit": '{{plain:glossary.tools.poisonersKit}}',
    "Navigator's Tools": '{{plain:glossary.tools.navigatorsTools}}', "Healer's Kit": '{{plain:glossary.tools.healersKit}}', "Calligrapher's Supplies": '{{plain:glossary.tools.calligraphersSupplies}}',
    "Smith's Tools": '{{plain:glossary.tools.smithsTools}}', "Tinker's Tools": '{{plain:glossary.tools.tinkersTools}}', "Cook's Utensils": '{{plain:glossary.tools.cooksUtensils}}'};
  const LANG = {Common:'{{plain:glossary.languages.common}}', Dwarvish:'{{plain:glossary.languages.dwarvish}}', Elvish:'{{plain:glossary.languages.elvish}}', Gnomish:'{{plain:glossary.languages.gnomish}}',
    Halfling:'{{plain:glossary.languages.halfling}}', Draconic:'{{plain:glossary.languages.draconic}}', Giant:'{{plain:glossary.languages.giant}}', Goblin:'{{plain:glossary.languages.goblin}}', Orc:'{{plain:glossary.languages.orc}}',
    Infernal:'{{plain:glossary.languages.infernal}}', Abyssal:'{{plain:glossary.languages.abyssal}}', Celestial:'{{plain:glossary.languages.celestial}}', Primordial:'{{plain:glossary.languages.primordial}}', Sylvan:'{{plain:glossary.languages.sylvan}}', Undercommon:'{{plain:glossary.languages.undercommon}}',
    'Deep Speech':'{{plain:glossary.languages.deepSpeech}}', "Thieves' Cant":'{{plain:glossary.languages.thievesCant}}', Druidic:'{{plain:glossary.languages.druidic}}'};
  const pf = D.profs || {armor:[], weapons:[], tools:[], langs:[]};
  (pf.armor||[]).forEach(x => { const k = x==='Shields' ? 'Shields' : x+' armour'; put(k, ARM[k] || ['{{plain:glossary.core.armour}}', '{{plain:glossary.core.youCanWearArmour kind='+x.toLowerCase()+'}}']); });
  (pf.weapons||[]).forEach(x => { const k = x+' weapons'; put(k, WPN[k] || ['{{plain:glossary.core.weapons}}', '{{plain:glossary.core.addYourProficiencyBonus pb='+pb+' kind='+x.toLowerCase()+'}}']); });
  (pf.tools||[]).forEach(x => { const k = profKey(x); put(k, ['{{plain:glossary.core.tool}}', '{{plain:glossary.core.addYourProficiencyBonus2 pb='+pb+'}}'+(TOOL[k] ? '\n• '+TOOL[k] : '')]); });
  (pf.langs||[]).forEach(x => { const k = profKey(x); put(k, ['{{plain:glossary.core.language}}', '{{plain:glossary.core.youSpeakReadAnd}}'+(LANG[k] ? '\n• '+LANG[k] : '')]); });
  put('Passive Perception', ['{{plain:glossary.core.passivePerception.label}}', '{{plain:glossary.core.passivePerception.text perception='+D.passive.perception+'}}'], false);
  put('Passive Investigation', ['{{plain:glossary.core.passiveInvestigation.label}}', '{{plain:glossary.core.passiveInvestigation.text investigation='+D.passive.investigation+'}}'], false);
  put('Passive Insight', ['{{plain:glossary.core.passiveInsight.label}}', '{{plain:glossary.core.passiveInsight.text insight='+D.passive.insight+'}}'], false);
})();
// the terms G has before the core rules and the tracked features' plain entries (resTerm) go in: an item's charges
// counter's plain entry gives way to the item's own tooltip later (itemTips, §11), a pack's entry never does
const G_OWN = new Set(Object.keys(G));
// Core rules every sheet links to (actions, damage types, advantage, rests, boosts, coins, tracked features).
// A pack may have written richer, character-specific ones already; those are kept.
(() => {
  const put = (k, v) => { if (!G[k]) G[k] = v; };
  const shortBack = RES.filter(r => r.short).map(r => '• '+(r.label || r.name)).join('\n');
  put('Action', ['{{plain:glossary.core.action.label}}', '{{plain:glossary.core.action.text}}']);
  put('Bonus action', ['{{plain:glossary.core.bonusAction.label}}', '{{plain:glossary.core.bonusAction.text}}']);
  put('Reaction', ['{{plain:glossary.core.reaction.label}}', '{{plain:glossary.core.reaction.text}}']);
  put('Ritual', ['{{plain:glossary.core.ritual.label}}', '{{plain:glossary.core.ritual.text}}']);
  put('Free / once per turn', ['{{plain:glossary.core.freeOncePerTurn.label}}', '{{plain:glossary.core.freeOncePerTurn.text}}']);
  // damage types: what they are and what usually resists them (roll cards and spell lines link here)
  const DT = {Acid:'{{plain:glossary.damageTypes.acid}}', Bludgeoning:'{{plain:glossary.damageTypes.bludgeoning}}', Cold:'{{plain:glossary.damageTypes.cold}}',
    Fire:'{{plain:glossary.damageTypes.fire}}', Force:'{{plain:glossary.damageTypes.force}}', Lightning:'{{plain:glossary.damageTypes.lightning}}',
    Necrotic:'{{plain:glossary.damageTypes.necrotic}}', Piercing:'{{plain:glossary.damageTypes.piercing}}', Poison:'{{plain:glossary.damageTypes.poison}}',
    Psychic:'{{plain:glossary.damageTypes.psychic}}', Radiant:'{{plain:glossary.damageTypes.radiant}}', Slashing:'{{plain:glossary.damageTypes.slashing}}', Thunder:'{{plain:glossary.damageTypes.thunder}}'};
  Object.entries(DT).forEach(([k, t]) => put(k, ['{{plain:glossary.core.damageType}}', '{{plain:glossary.core.resistanceHalvesItVulnerabil text='+t+'}}']));
  put('Damage', ['{{plain:glossary.core.damage.label}}', '{{plain:glossary.core.damage.text}}']);
  // conditions and exhaustion (§12b: the conditions drawer and the roll steps link here); exhaustion by rules edition
  const CT = {Blinded:'{{plain:glossary.conditions.blinded}}', Charmed:'{{plain:glossary.conditions.charmed}}', Deafened:'{{plain:glossary.conditions.deafened}}',
    Frightened:'{{plain:glossary.conditions.frightened}}', Grappled:'{{plain:glossary.conditions.grappled}}', Incapacitated:'{{plain:glossary.conditions.incapacitated}}',
    Invisible:'{{plain:glossary.conditions.invisible}}', Paralyzed:'{{plain:glossary.conditions.paralyzed}}', Petrified:'{{plain:glossary.conditions.petrified}}',
    Poisoned:'{{plain:glossary.conditions.poisoned}}', Prone:'{{plain:glossary.conditions.prone}}', Restrained:'{{plain:glossary.conditions.restrained}}',
    Stunned:'{{plain:glossary.conditions.stunned}}', Unconscious:'{{plain:glossary.conditions.unconscious}}'};
  Object.entries(CT).forEach(([k, t]) => put(k, ['{{plain:glossary.conditions.label}}', t]));
  put('Exhaustion', ['{{plain:glossary.conditions.label}}', D.ed === 2014 ? '{{plain:glossary.conditions.exhaustion2014}}' : '{{plain:glossary.conditions.exhaustion2024}}']);
  put('Advantage', ['{{plain:glossary.core.advantage.label}}', '{{plain:glossary.core.advantage.text}}']);
  put('Disadvantage', ['{{plain:glossary.core.disadvantage.label}}', '{{plain:glossary.core.disadvantage.text}}']);
  put('Short rest', ['{{plain:glossary.core.shortRest.label}}', '{{plain:glossary.core.shortRest.text}}'+(shortBack ? '\n## 🔁 Comes back\n'+shortBack : '')]);
  put('Long rest', ['{{plain:glossary.core.longRest.label}}', '{{plain:glossary.core.longRest.text}}']);
  put('Heroic Inspiration', ['{{plain:glossary.core.heroicInspiration.label}}', '{{plain:glossary.core.heroicInspiration.text}}']);
  // the Inspiration & Blessings box on roll cards links to these (a pack or a tracked feature may have written richer ones)
  put('Guidance', ['{{plain:glossary.core.guidance.label}}', '{{plain:glossary.core.guidance.text}}']);
  put('Bless', ['{{plain:glossary.core.bless.label}}', '{{plain:glossary.core.bless.text}}']);
  put('Bardic Inspiration', ['{{plain:glossary.core.bardicInspiration.label}}', '{{plain:glossary.core.bardicInspiration.text}}']);
  put('Tactical Mind', ['{{plain:glossary.core.tacticalMind.label}}', '{{plain:glossary.core.tacticalMind.text}}']);
  put('Halfling Luck', ['{{plain:glossary.core.halflingLuck.label}}', '{{plain:glossary.core.halflingLuck.text}}']);
  // class features the trackers move uses with (src/classes.js), for the classes on this sheet only: their bubbles
  // explain the rule, the tracker's own entry (resTerm, below) would only repeat its description
  const has = n => DATA.classes.some(k => k.name === n);
  if (has('Cleric') || has('Paladin')) put('Channel Divinity', ['{{plain:glossary.core.channelDivinity.label}}', '{{plain:glossary.core.channelDivinity.text}}']);
  if (has('Druid')) put('Wild Shape', ['{{plain:glossary.core.wildShape.label}}', '{{plain:glossary.core.wildShape.text}}']);
  if (has('Sorcerer')) put('Flexible Casting', ['{{plain:glossary.core.flexibleCasting.label}}', '{{plain:glossary.core.flexibleCasting.text}}']);
  if (has('Wizard')) put('Arcane Recovery', ['{{plain:glossary.core.arcaneRecovery.label}}', '{{plain:glossary.core.arcaneRecovery.text}}']);
  if (has('Warlock')) put('Magical Cunning', ['{{plain:glossary.core.magicalCunning.label}}', '{{plain:glossary.core.magicalCunning.text}}']);
  // the class extras of 3 Nov (src/classes.js, §8c), only where the sheet has them: written in our own words
  if (D.reckless) put('Reckless Attack', ['{{plain:glossary.core.recklessAttack.label}}', '{{plain:glossary.core.recklessAttack.text}}']);
  if (D.wildMagic) { put('Wild Magic Surge', ['{{plain:glossary.core.wildMagicSurge.label}}', '{{plain:glossary.core.wildMagicSurge.text}}']);
    put('Tides of Chaos', ['{{plain:glossary.core.tidesOfChaos.label}}', '{{plain:glossary.core.tidesOfChaos.text}}']); }
  if (D.soulknife) { put('Psionic Energy', ['{{plain:glossary.core.psionicEnergy.label}}', '{{plain:glossary.core.psionicEnergy.text}}']);
    put('Psi-Bolstered Knack', ['{{plain:glossary.core.psiBolsteredKnack.label}}', '{{plain:glossary.core.psiBolsteredKnack.text}}']);
    put('Psychic Blades', ['{{plain:glossary.core.psychicBlades.label}}', '{{plain:glossary.core.psychicBlades.text}}']);
    if (D.rogue >= 9) put('Homing Strikes', ['{{plain:glossary.core.homingStrikes.label}}', '{{plain:glossary.core.homingStrikes.text}}']); }
  // coins (the purse's coin names open these); n, the abbreviation, isn't used in the entry
  const coin = (n, v) => ['{{plain:glossary.coins.coin}}', '**'+v+'**'];
  put('Platinum', coin('pp', '1 pp = 10 gp.')); put('Gold', coin('gp', '{{plain:glossary.core.gold.label}}'));
  put('Electrum', coin('ep', '{{plain:glossary.core.electrum.label}}')); put('Silver', coin('sp', '{{plain:glossary.core.silver.label}}')); put('Copper', coin('cp', '{{plain:glossary.core.copper.label}}'));
  // rest-screen terms (§18e): hit points, hit dice, spell slots, Pact Magic
  lrTerms(); if (!G['Pact Magic slots']) G['Pact Magic slots'] = G['Pact Magic'];
  RES.forEach(r => { try { resTerm(r); } catch(_){} });   // every tracked feature (Bardic Inspiration, Sorcery Points…) gets a tooltip and links in text
})();
// Concentration, unless the pack explained it
if (!G['Concentration']) G['Concentration'] = ['{{plain:glossary.core.concentration.label}}', '{{plain:glossary.core.concentration.text}}'];

// ── Linking terms in text ──────────────────────────────────────────────────────────────────────────────────
// Aliases: words in prose that open an existing term (null = never link that word).
const GA = {'advantage':'Advantage','disadvantage':'Disadvantage','hidden':'Hide','hiding':'Hide','Halfling Luck':'Halfling Luck','Luck':'Halfling Luck',
  'Inspiration':'Heroic Inspiration','expertise':'Expertise','crit':'Critical hit','crits':'Critical hit','Critical hits':'Critical hit','natural 20':'Critical hit','Natural 20':'Critical hit',
  'opportunity attack':'Opportunity attack','opportunity attacks':'Opportunity attack','Opportunity attacks':'Opportunity attack','temporary HP':'Temporary HP','temp HP':'Temporary HP',
  'hit dice':'Hit dice','short rest':'Short rest','long rest':'Long rest','thrown':'Thrown','finesse':'Finesse','Ranged':null};
const PROF_KEYS = new Set(Object.keys(PROF_INFO()));
// GKEYS: the words linkify looks for in prose: every term except action names, coins, skills and proficiencies (too
// common, or tappable in their own cards only), plus the aliases. Longest first, so "Bonus action" beats "Action".
// GRE matches any of them as a whole word.
const GKEYS = Object.keys(G).filter(k=>!['Action','Bonus action','Reaction','Free','Free / once per turn','Move','Light','Platinum','Gold','Electrum','Silver','Copper'].includes(k) && !SKILL_INFO[k] && !PROF_KEYS.has(k) && !CORE_PROF.has(k))
  .concat(Object.keys(GA).filter(k=>GA[k])).sort((a,b)=>b.length-a.length);
const GRE = new RegExp('(^|[^A-Za-z-])(' + GKEYS.map(k=>k.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&')).join('|') + ')(?![A-Za-z])', 'g');
// every inventory item's tooltip (§11), after the word list above: tappable on the Gear tab, never linked in prose
itemTips();
// Turn glossary words in the text under root into tappable .term buttons: the first mention of each term per text
// node. Skips buttons, links, headings, roll cards, bubbles and other places where a button would be in the way.
// Then wraps chips whose text is a single term (weapon properties and masteries). Panels use markText() below, which
// does this and decorate() in one walk.
const LINK_SKIP = 'button,a,input,label,textarea,h1,nav,.tr > summary,.foldln,.roll,.bubble,.kv dd,.tag,.term,.num,.notelist,.changes,script,style';
function linkify(root){
  if (!root) return;
  textNodes(root, LINK_SKIP).forEach(n => { const out = linkHtml(n.nodeValue, esc); if (out != null) swapText(n, out); });
  linkChips(root);
}
// The text nodes under root that aren't blank, in document order, each with which of the skip selectors it sits
// inside: [[node, [in skips[0]?, in skips[1]?…]]…]. Each element is matched once and its children inherit that
// (#89: a closest() per text node up its ancestors cost ~40 ms of a full render at 4x CPU); a subtree inside every
// selector, or in skipRoots (elements already done, markText), isn't entered.
function textWalk(root, skips, skipRoots){
  const out = [], walk = (el, inn) => {
    for (let c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) { if (c.nodeValue.trim()) out.push([c, inn]); continue; }
      if (c.nodeType !== 1 || (skipRoots && skipRoots.has(c))) continue;
      const ci = inn.map((x, i) => x || c.matches(skips[i]));
      if (!ci.every(Boolean)) walk(c, ci);
    }
  };
  const inn = skips.map(q => !!root.closest(q));
  if (!inn.every(Boolean)) walk(root, inn);
  return out;
}
// the text nodes under root that aren't blank and not inside skip (decorate, linkify)
const textNodes = (root, skip, skipRoots) => textWalk(root, [skip], skipRoots).filter(([, [x]]) => !x).map(([n]) => n);
// a text node replaced by html (in a <span>)
const swapText = (n, html) => { const span = document.createElement('span'); span.innerHTML = html; n.replaceWith(span); };
// text s with its glossary terms as .term buttons (the first mention of each), the text between them through
// between(text) (esc, or the dice styling: markText); null when s has no term
function linkHtml(s, between){
  const used = new Set(); let out = '', last = 0, m, hit = false;
  GRE.lastIndex = 0;
  while ((m = GRE.exec(s))){
    const word = m[2], key = G[word] ? word : GA[word];
    const start = m.index + m[1].length;
    if (!key || used.has(key)) continue;
    used.add(key); hit = true;
    out += between(s.slice(last, start)) + '<button type="button" class="term" data-term="'+esc(key)+'">'+esc(word)+'</button>';
    last = start + word.length;
  }
  return hit ? out + between(s.slice(last)) : null;
}
function linkChips(root){
  // chips that are a single property or mastery name (Light only links here, never in prose)
  // (not a chip that is a glossary button itself: the spells' casting-time tag, #368: a button inside a button)
  root.querySelectorAll('.chip:not(.toggle):not(button.term)').forEach(ch => {
    if (ch.querySelector('.term')) return;
    const base = ch.textContent.replace(/\s*\(.*\)$/,'').replace(/:.*$/,'').trim();
    if (G[base]) ch.innerHTML = '<button type="button" class="term" data-term="'+esc(base)+'">'+esc(ch.textContent)+'</button>';
  });
}
// ── Type cues ──────────────────────────────────────────────────────────────────────────────────────────────
// Matches, as groups: dice ("2d6", "d20s", "1d8 + 3"), DCs ("DC 15"), distances ("9 m", "1.5 km", and in feet when
// chosen, §3b: "30 ft"). A range ("24/96 m") is one distance, so the units pass sees it whole.
const DEC_RE = /(\b\d*d(?:4|6|8|10|12|20|100)s?(?:\s?[+−-]\s?\d+)?\b)|(\bDC\s?\d+\b)|(\b(?:\d+(?:[.,]\d+)?\/)?\d+(?:[.,]\d+)?\s?(?:km|m|ft|miles?)\b)/g;
// Wrap dice, DCs and distances in the text under root in .dice / .dc / .dist spans (the styles add the die icon,
// badge and mono). Roll cards only get the dice cue: their DCs and numbers have their own layout.
// Called on every new node by the MutationObserver set up at start-up (textObs below, §99), so it must skip what it
// already wrapped. skipRoots: subtrees left out (markText has done them).
const DEC_SKIP = 'button,a,input,textarea,label,select,script,style,h1,h2,h3,.num,.dice,.dc,.dist,.qty,.k,.v,.eyebrow,.die,.mod,.roll .n,.fx,.dsw';
function decorate(root, skipRoots){
  if (!root) return;
  textNodes(root, DEC_SKIP, skipRoots).forEach(n => { const html = decHtml(n.nodeValue, n.parentElement); if (html != null) swapText(n, html); });
}
// text s (in parent el) as escaped HTML with its dice, DCs and distances wrapped; null when there's none
function decHtml(s, el){
  DEC_RE.lastIndex = 0; if (!DEC_RE.test(s)) return null; DEC_RE.lastIndex = 0;
  const diceOnly = !!(el && el.closest('.roll'));
  if (diceOnly && !/\d*d(?:4|6|8|10|12|20|100)\b|d(?:4|6|8|10|12|20|100)s\b/.test(s)) return null;
  return esc(s).replace(DEC_RE, (m, d, dc, dist) => diceOnly && !d ? m : '<span class="'+(d?'dice':dc?'dc':'dist')+'">'+m+'</span>');
}
// linkify() and decorate() on these roots in one walk of their text (#89: a full render walked every panel's text three
// times, linkify, decorate and the observer's decorate again). A text node gets its terms first; the text around them
// then gets the dice styling, as decorate() would have seen it after linkify(). Then the observer's waiting records are
// taken here: what they added outside these roots gets decorate(), skipping the roots, so nothing is walked twice. Later
// repaints go through the observer. Called while render() writes (§4 layoutQ: paintRes, the notes…), it does only its
// roots and leaves the records to render()'s markPage(), which then leaves those roots out.
let textDone = null;   // roots done during this render, for markPage
function markText(...roots){
  roots = roots.filter(Boolean); if (!roots.length) return;
  markRoots(roots);
  if (typeof layoutQ !== 'undefined' && layoutQ) { if (!textDone) textDone = new Set(); roots.forEach(r => textDone.add(r)); return; }
  markRest(roots, new Set(roots));
}
// render()'s one walk (§13): its panels, minus what was done while it wrote, then everything else it added (the header,
// the dock) through the observer's records
function markPage(...roots){
  const done = textDone || new Set(); textDone = null;
  markRoots(roots.filter(Boolean), done); markRest(roots.concat([...done]), new Set([...roots, ...done]));
}
function markRoots(roots, skipRoots){
  roots.forEach(root => {
    textWalk(root, [LINK_SKIP, DEC_SKIP], skipRoots).forEach(([n, [noLink, noDec]]) => {
      const p = n.parentElement, s = n.nodeValue;
      // (text between terms with dice in it gets its own <span>, as decorate() replacing that text node gave)
      const out = noLink ? null : linkHtml(s, t => { const d = noDec ? null : decHtml(t, p); return d == null ? esc(t) : '<span>' + d + '</span>'; });
      const html = out != null ? out : noDec ? null : decHtml(s, p);
      if (html != null) swapText(n, html);
    });
    linkChips(root);
  });
}
// the observer's waiting records: what they added outside roots gets decorate() (done: subtrees left out)
function markRest(roots, done){
  if (!textObs) return;
  const seen = new Set();
  textObs.takeRecords().forEach(m => m.addedNodes.forEach(n => { const el = n.nodeType === 1 ? n : n.parentElement;
    if (!el || seen.has(el) || !el.isConnected || roots.some(r => r.contains(el))) return; seen.add(el); decorate(el, done); }));
}
// Every dice mention anywhere gets the dice style, whatever painted it (bubbles, drawers, dialogs, roll cards…):
// observes document.body from start-up (§99)
// Each element once per batch, and nothing inside the dice and effect overlays (.fx: the dice canvas, flat dice, bursts;
// DEC_SKIP leaves their text alone anyway): a throw added them on every roll and each got a whole pass (#315, review J5).
const OBS_SKIP = '.fx';
// the elements a batch of mutation records m added (text nodes as their parent), once each, overlays left out
function obsRoots(ms, chars){
  const out = new Set();
  ms.forEach(m => { if (chars && m.type === 'characterData') out.add(m.target.parentElement || m.target);
    else m.addedNodes.forEach(n => out.add(n.nodeType === 1 ? n : n.parentElement || n)); });
  return [...out].filter(e => e && !(e.nodeType === 1 && e.closest && e.closest(OBS_SKIP)));
}
const textObs = window.MutationObserver ? new MutationObserver(ms => { obsRoots(ms).forEach(e => { if (e.nodeType === 1) decorate(e); }); }) : null;
// ── Tooltip bubbles ────────────────────────────────────────────────────────────────────────────────────────
// Escape a line, then turn **bold** into <b>.
const fmtB = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
// Glossary body markup → HTML. The first line is the gist. "**x**" is bold, "## Heading" starts a section (a leading
// emoji is dropped), "• " lines become a list, and a line that is just "OR" draws a choice divider.
// A body without line breaks is returned as one escaped line.
function fmtTip(s){
  s = String(s||''); if (!s.includes('\n')) return fmtB(s);
  let out = '', list = false;
  s.split('\n').forEach(line => {
    const t = line.trim(), li = t.startsWith('• ');
    if (list && !li) { out += '</ul>'; list = false; }
    if (!t) return;
    if (t==='OR') { out += '<div class="or"><span>or</span></div>'; return; }
    if (t.startsWith('## ')) out += '<div class="th">'+fmtB(t.slice(3).replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u,''))+'</div>';
    else if (li) { if (!list) { out += '<ul class="tl">'; list = true; } out += '<li>'+fmtB(t.slice(2))+'</li>'; }
    else out += '<p>'+fmtB(t)+'</p>';
  });
  return out + (list ? '</ul>' : '');
}
// Tooltips written for one roll card (#51, 11 Nov): the explanation of a rider or a reroll row and the advantage /
// disadvantage note on the d20 line moved off the card into these. Keyed by the button's data-tip (cardTip, §8),
// [category, body] like G; the title is the button's data-term. Kept apart from G so a rider's "Sneak Attack" never
// replaces the glossary's own entry, and with no trackers in the footer (the card has the buttons).
const CARD_G = new Map();
let tipFor = null;   // the .term element whose bubble is open
// Close the open bubble. dir: 'now' (remove at once), 'fade' or nothing (fade where it is), 'left' / 'right' / other
// (slide out that way). The old bubble loses its id at once, so a new one can open while it leaves.
function closeTip(dir){
  const b = document.getElementById('bubble');
  // focus inside the bubble (a keyboard player pressed its button or ✕, or Escape): back to the word that opened it
  if (b && tipFor && tipFor.isConnected && b.contains(document.activeElement)) tipFor.focus({ preventScroll: true });
  if (tipFor) tipFor.setAttribute('aria-expanded','false'); tipFor = null; document.body.classList.remove('tipopen');
  { const sp = document.getElementById('tipspace'); if (sp) sp.remove(); }   // (the end-of-page room made for a long tip)
  if (!b) return;
  b.id = ''; // a new bubble can open while this one leaves
  if (dir === 'now' || keyNow) { b.remove(); return; }   // (Escape or a key: gone at once, DESIGN.md §3.3)
  if (!dir || dir === 'fade' || reduceMotion()) {          // fade out right where it is, pinned to its word (it shrinks back toward it; reduced motion: a 150 ms fade, no scale)
    const rm = reduceMotion();
    b.style.transition = rm ? 'opacity .15s linear' : 'opacity .13s '+EASE.out+', transform .13s '+EASE.out; b.style.opacity = '0'; if (!rm) b.style.transform = 'scale(.95)';
    setTimeout(() => b.remove(), rm ? 160 : 140); return;
  }
  const to = dir === 'left' ? 'translateX(-120%)' : dir === 'right' ? 'translateX(120%)' : 'translateY(60px)';
  b.style.transition = 'transform .18s '+EASE.out+', opacity .18s '+EASE.out; b.style.transform = to; b.style.opacity = '0';
  setTimeout(() => b.remove(), 180);
}
// Open the bubble for el's data-term, pinned to el (or close it if it's already open). The bubble has a ✕, the
// category (or the feature's source), the title, the body, and a footer with trackers, inventory and buttons.
// Placement: below the word unless it only fits above; page words scroll with the page, words in the sticky header
// or in an overlay (roll sheet, drawers, dialogs) get a fixed bubble drawn above that layer.
function toggleTip(el){
  if (tipFor === el) return closeTip();
  closeTip();
  // an item's name on the Gear tab or in Lost or left behind (data-item, §11 itemName) opens the item's own entry, even
  // when the glossary explains that name as something else (the Shield spell, the Light cantrip)
  // a tip written for one roll card (data-tip: the advantage dice, a rider row; CARD_G above) opens its own entry
  const item = el.dataset.item ? ITEM_G.get(el.dataset.term) : null, card = el.dataset.tip ? CARD_G.get(el.dataset.tip) : null, g = card || item || G[el.dataset.term]; if (!g) return;
  // a dialog (not a tooltip: it holds buttons), named by its term
  // an item's or spell's painted token at the top (#506, §11 itemArtOf; /art/tokens/spells/), once its index is in: never a box that grows after placing
  const term = el.dataset.term, art = !card && (item || ITEM_TIPS.has(term)) ? (ITIC ? itemArtOf(term) : (loadItemIcons(), '')) : (!card && !item && SPELL_TIPS.has(term) ? spellArtOf(term) : '');
  // (an item's token is a button: tap it for the big painting, loaded only then, §11 openItemArt; H13-3, Menno 8 Dec.
  // A spell's token has no bigger version, so it stays a picture.)
  const isItemArt = !card && (item || ITEM_TIPS.has(term));
  const b = document.createElement('div'); b.id = 'bubble'; b.className = 'bubble'; b.setAttribute('role','dialog'); b.setAttribute('aria-label', el.dataset.term);
  const kb = !!(el.matches && el.matches(':focus-visible'));
  b.innerHTML = '<button type="button" class="bclose" data-act="tipclose" aria-label="{{attr:glossary.bubble.close}}"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button><div class="bscroll">'+(art ? (isItemArt ? '<button type="button" class="bzoom" data-zoom="'+esc(term)+'" aria-label="{{attr:gear.panel.showPicture name='+esc(term)+'}}"><img class="btok" src="'+esc(art)+'" alt="" width="64" height="64" decoding="async"></button>' : '<img class="btok" src="'+esc(art)+'" alt="" width="64" height="64" decoding="async">') : '')+'<div class="bk">'+esc((!item && !card && srcTag(el.dataset.term)) || g[0])+'</div><div class="bt'+(g[4]?' hassub':'')+'"><span>'+esc(el.dataset.term)+'</span>'+(g[4]?'<span class="bsub">'+esc(g[4])+'</span>':'')+'</div><div class="bx">'+fmtTip(g[1])+'</div></div>'
    // trackers and buttons sit in a footer under the scrolling text, so they stay in reach on long tooltips
    + (() => { const f = (card ? '' : useBlock(el.dataset.term)+invBlock(el.dataset.term)+condBlock(el.dataset.term))+(g[3]?'<div class="ba">'+g[3]+'</div>':''); return f ? '<div class="bfoot">'+f+'</div>' : ''; })();
  b.querySelectorAll('.bx,.bw > span').forEach(decorate);
  if (keyNow) b.style.transition = 'none';   // opened from the keyboard: no grow-in (it gets its transition back for closing)
  enterPre(b); document.body.appendChild(b);   // no swipe-to-close: tooltips can scroll now; close with ✕ or a tap outside
  // A long tooltip on a word in the page that doesn't fit the gap below it: the page first scrolls up (at once, no
  // animation), just enough, at most until the word sits under the sticky header, so the tooltip gets the screen
  // below its word instead of a small window (Menno, 26 Nov: "when you click an item with long tooltip thats in the
  // middle of the screen, the screen Scrolls up to make the tooltip bigger"). Short tooltips open as before.
  { const sc = b.querySelector('.bscroll');
    if (sc && !el.closest('.top, #dock, .restbox, #hpedit, .modal')) {
      const r = el.getBoundingClientRect(), top = $('.top'), hb = top ? top.getBoundingClientRect().bottom : 0;
      const need = b.offsetHeight - (window.innerHeight - r.bottom - 24), up = Math.min(need, r.top - hb - 8);
      // near the end of the page there's nothing left to scroll: a spacer under the page makes the room, so a tip at the
      // bottom gets the same big bubble as one in the middle (Menno, 9 Dec); it goes when the tip closes
      if (need > 0 && up > 0) { const left = document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
        if (left < up) { const sp = document.getElementById('tipspace') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'tipspace', ariaHidden: 'true' }));
          sp.style.height = (up - left + (parseFloat(sp.style.height) || 0)) + 'px'; }
        window.scrollBy({ top: up, behavior: 'instant' }); }
    } }
  // long tooltips: shrink the scrolling part so the whole bubble fits in the bigger gap above or below its word
  { const r0 = el.getBoundingClientRect(), top0 = el.closest('.top') ? 0 : (($('.top') || {getBoundingClientRect:()=>({bottom:0})}).getBoundingClientRect().bottom);
    // (the bottom tab bar doesn't count: a tooltip draws over it for more room, Menno 25 Nov; z-index below)
    const room = Math.max(window.innerHeight - r0.bottom - 24, r0.top - 24 - top0), sc = b.querySelector('.bscroll');
    if (sc && b.offsetHeight > room) sc.style.maxHeight = Math.max(120, sc.clientHeight - (b.offsetHeight - room))+'px';
    if (sc) b.classList.toggle('bscrolls', sc.scrollHeight > sc.clientHeight + 2); }
  const rc = el.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
  const w = b.offsetWidth, h = b.offsetHeight, gutter = 12;
  let left = Math.min(Math.max(gutter, rc.left + rc.width/2 - w/2), vw - w - gutter);
  // above only if it fits fully below the sticky header; otherwise go below (and scroll it into view further down)
  const hdr = el.closest('.top') ? 0 : (($('.top') || {getBoundingClientRect:()=>({bottom:0})}).getBoundingClientRect().bottom);
  const below = rc.bottom + 10 + h < vh - 8 || rc.top - 10 - h < hdr + 8;
  // words in the page: page coordinates, so the bubble scrolls with its word and slides under the header.
  // words in the sticky header (stat panels): stay fixed, above everything.
  // words in fixed layers (roll sheet, windows, dialogs): fixed too, and drawn above that layer
  const overlay = !!el.closest('#dock, .restbox, #hpedit, .modal');
  const inTop = overlay || !!el.closest('.top');
  const sx = inTop ? 0 : window.scrollX, sy = inTop ? 0 : window.scrollY;
  b.style.position = inTop ? 'fixed' : 'absolute'; // (a tooltip under its word in the page: 21, over the bottom tab bar, which lives in the sticky header's layer (20);
  // it can't reach the header, which is above its word. One above its word stays under the header, 15)
  b.style.zIndex = overlay ? '120' : inTop ? '50' : below ? '21' : '15';
  b.style.left = (left + sx) + 'px';
  b.style.top = ((below ? rc.bottom + 10 : rc.top - h - 10) + sy) + 'px';
  b._anchorTop = rc.top; b._top0 = parseFloat(b.style.top);   // lets a tip inside a scrolling panel follow its word
  b.classList.add(below ? 'down' : 'up');
  b.style.setProperty('--tx', Math.min(Math.max(14, rc.left + rc.width/2 - left), w - 14) + 'px');
  enterGo(b); if (b.style.transition === 'none') requestAnimationFrame(() => requestAnimationFrame(() => { b.style.transition = ''; }));   // (it grows from its word: transform-origin follows --tx and .up / .down, app.css)
  el.setAttribute('aria-expanded','true'); el.setAttribute('aria-controls','bubble'); tipFor = el; document.body.classList.add('tipopen');
  // opened from the keyboard: focus moves into the bubble (its first button: Activate, Use…, else ✕), so its buttons
  // aren't a hundred Tabs away at the end of the page (accessibility check, 3 Nov 2026)
  if (kb) { const f = b.querySelector('.bfoot button:not([disabled])') || b.querySelector('.bclose'); if (f) f.focus({ preventScroll: true }); }
  // if the bottom of the tooltip (where its buttons are) is off-screen, scroll down just enough to show it,
  // without pushing the word it belongs to up under the sticky header
  if (!inTop) {
    const over = b.getBoundingClientRect().bottom - (window.innerHeight - 12);
    if (over > 0) {
      const top = $('.top'), hb = top ? top.getBoundingClientRect().bottom : 0;
      const room = el.getBoundingClientRect().top - hb - 12;
      const by = Math.min(over, Math.max(0, room));
      if (by > 0) window.scrollBy({top: by, behavior: reduceMotion() ? 'auto' : 'smooth'});
    }
  }
}
// Escape closes the bubble
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeTip(); });
// Scrolling keeps the bubble on its word; it only fades once the word has left the screen (or slid under the header).
// Capture phase, so scrolls inside drawers count too.
window.addEventListener('scroll', () => {
  if (!tipFor) return;
  if (!tipFor.isConnected) return closeTip();
  if (tipFor.closest('.top')) {
    // words inside a scrolling panel in the header (Quick roll, menu): the bubble rides along with its word
    const sc = tipFor.closest('.restbox'); if (!sc) return;
    const r = tipFor.getBoundingClientRect(), br = sc.getBoundingClientRect();
    if (r.bottom < br.top || r.top > br.bottom) return closeTip();
    const b = $('#bubble'); if (b && b._top0 != null) b.style.top = (b._top0 + r.top - b._anchorTop) + 'px';
    return;
  }
  const r = tipFor.getBoundingClientRect(), top = $('.top'), hb = top ? top.getBoundingClientRect().bottom : 0;
  if (r.bottom < hb || r.top > window.innerHeight || r.width === 0) closeTip();
}, {passive:true, capture:true});
// a resize moves everything, so the bubble just closes
window.addEventListener('resize', closeTip);


