/* ============================================================================
   §11b GROW — the 📈 Grow tab, for every character: what the next 3–5 levels bring, pathways, multiclass dips, and
   the player's own plan (Menno, 4 Nov: "see the next couple of levels and what options or pathways there are per
   class / multiclass"; "certain pathways can be selected as favourite … into certain actions or spells").
   Where each piece comes from:
     • feature names and their short texts: the player's own D&D Beyond data (DATA.classes[].next, compact() §1, which
       keeps the next levels' features; older saved sheets have none: the tab then says ☰ → Sync once);
     • hit points, proficiency bonus, spell slots (slotsFor §2: the multiclass caster rules), cantrips and spells
       known or prepared: worked out by the rules; the counts are the class tables of the class's rules edition (2024:
       SRD 5.2; 2014: numbers only) and, for an Eldritch Knight or Arcane Trickster, the subclass's (numbers only);
       Ability Score Improvement and subclass levels when D&D Beyond's list is missing;
     • other classes' level 1, hit die, multiclass proficiencies and prerequisites (GROW_SRD): short summaries of the
       System Reference Document 5.2 by Wizards of the Coast, CC-BY-4.0 (credited in README and Privacy & terms).
       Never publisher text that isn't in the SRD; subclass options: "your book has the options".
   The plan: S.plan (§3, PLAN_MAX / keepPlan): the ★ pathway and per-level marks (ASI or feat, which feat, the subclass,
   spells or actions to aim for). In the tracker, so it follows the player to other devices, survives a sync and shows
   read-only to party viewers. Built lazily: only when the tab is opened (growDirty, like the Spells tab's spellsDirty).
   Defines: GROW_SRD, GROW_L1_2014, growL1, GROW_SPELLS, GROW_SPELLS_2014, GROW_SPELLS_SUB, growTable, GROW_PICK, growDirty, growOpen, growBase, growStep, growPath, growPaths, growPlanPath,
     growModAt, growAbTxt, growAsiChip, growAbPick, growSpellTxt, growHtml, growPanel, paintGrow, growRemote, growSet, growNote, growMark, growStar; a 'change' listener for the plan's text fields and the ASI's abilities list.
   Relies on: DATA, D, S, save, VIEW, ui, saveUi, esc, sgn, ORD, slotsFor (§2–§3), fillTpl (§2), classEmo (§10), linkify,
     decorate (§16), ABIL, ABIL_NAME (§1), PLAN_MAX, keepPlan, planAb, planAbAdd, planRoom (§3). Events: data-act grown, gstar, gmark (§20).
   ============================================================================ */
// ── Rules data (SRD 5.2, CC-BY-4.0; summaries in our own words) ──────────────────────────────────────────────
// Per class: hit die, multiclass prerequisite (every group needs a 13 in one of its abilities), what level 1 gives, the
// proficiencies a multiclass level 1 adds (2024 rules). The prerequisites are the same on the 2014 rules.
const GROW_SRD = {
  Barbarian: { hd: 12, need: [['str']], l1: 'Rage (a bonus action: extra damage, resistance to weapon damage, advantage on Strength), Unarmored Defense (10 + DEX + CON without armour) and Weapon Mastery.', prof: 'Shields, martial weapons' },
  Bard: { hd: 8, need: [['cha']], l1: 'Bardic Inspiration (a bonus die you hand an ally) and spellcasting with Charisma.', prof: 'Light armour, one skill, one musical instrument' },
  Cleric: { hd: 8, need: [['wis']], l1: 'Spellcasting with Wisdom and a Divine Order: Protector (heavy armour, martial weapons) or Thaumaturge (an extra cantrip, a bonus on Arcana or Religion).', prof: 'Light and medium armour, shields' },
  Druid: { hd: 8, need: [['wis']], l1: 'Spellcasting with Wisdom, Druidic (the druids’ secret language) and a Primal Order: Magician or Warden.', prof: 'Light armour, shields' },
  Fighter: { hd: 10, need: [['str', 'dex']], l1: 'A Fighting Style feat, Second Wind (a bonus action: heal 1d10 + your Fighter level) and Weapon Mastery.', prof: 'Light and medium armour, shields, martial weapons' },
  Monk: { hd: 8, need: [['dex'], ['wis']], l1: 'Martial Arts (DEX for unarmed strikes and Monk weapons, a Martial Arts die, an unarmed strike as a bonus action) and Unarmored Defense (10 + DEX + WIS).', prof: '' },
  Paladin: { hd: 10, need: [['str'], ['cha']], l1: 'Lay on Hands (a pool of healing, 5 × your Paladin level), spellcasting with Charisma and Weapon Mastery.', prof: 'Light and medium armour, shields, martial weapons' },
  Ranger: { hd: 10, need: [['dex'], ['wis']], l1: 'Spellcasting with Wisdom, Favored Enemy (Hunter’s Mark always prepared, a few free casts) and Weapon Mastery.', prof: 'Light and medium armour, shields, martial weapons, one skill' },
  Rogue: { hd: 8, need: [['dex']], l1: 'Expertise in two skills, Sneak Attack (1d6 extra damage once per turn), Thieves’ Cant and Weapon Mastery.', prof: 'Light armour, one skill, Thieves’ Tools' },
  Sorcerer: { hd: 6, need: [['cha']], l1: 'Spellcasting with Charisma and Innate Sorcery (a bonus action: a minute of stronger spells, twice per long rest).', prof: '' },
  Warlock: { hd: 8, need: [['cha']], l1: 'Pact Magic (spell slots that come back on a short rest) and an Eldritch Invocation.', prof: 'Light armour' },
  Wizard: { hd: 6, need: [['int']], l1: 'Spellcasting with Intelligence from a spellbook, Ritual Adept and Arcane Recovery.', prof: '' }
};
// What level 1 gives on the 2014 rules where it differs (no Weapon Mastery, no 2024 Orders, Innate Sorcery or level 1
// invocation; a Paladin's and Ranger's spells start at level 2): our own short summaries. The proficiencies a
// multiclass level 1 adds are the same (AppTester-04 report, 8 Nov: a 2014 sheet's dips named Weapon Mastery).
const GROW_L1_2014 = {
  Barbarian: 'Rage (a bonus action: extra damage, resistance to bludgeoning, piercing and slashing damage, advantage on Strength) and Unarmored Defense (10 + DEX + CON without armour).',
  Cleric: 'Spellcasting with Wisdom and a Divine Domain (its spells and features start at level 1).',
  Druid: 'Spellcasting with Wisdom and Druidic (the druids’ secret language).',
  Fighter: 'A Fighting Style and Second Wind (a bonus action: heal 1d10 + your Fighter level, once per short rest).',
  Paladin: 'Divine Sense (where celestials, fiends and undead are) and Lay on Hands (a pool of healing, 5 × your Paladin level). Spellcasting starts at level 2.',
  Ranger: 'Favored Enemy and Natural Explorer (a chosen kind of foe and terrain you know well). Spellcasting starts at level 2.',
  Rogue: 'Expertise in two skills, Sneak Attack (1d6 extra damage once per turn) and Thieves’ Cant.',
  Sorcerer: 'Spellcasting with Charisma and a Sorcerous Origin (its feature starts at level 1).',
  Warlock: 'An Otherworldly Patron and Pact Magic (spell slots that come back on a short rest).',
  Wizard: 'Spellcasting with Intelligence from a spellbook and Arcane Recovery.'
};
// what level 1 of class n gives on this sheet's rules ('' when the SRD doesn't have it)
const growL1 = n => GROW_SRD[n] ? (D.ed === 2014 && GROW_L1_2014[n]) || GROW_SRD[n].l1 : '';
// a class the SRD doesn't have, whose multiclass prerequisite is still known
const GROW_NEED = Object.assign({ Artificer: [['int']] }, Object.fromEntries(Object.entries(GROW_SRD).map(([k, v]) => [k, v.need])));
// 2024 class tables (SRD 5.2): cantrips known [from level, count] and prepared spells by class level 1–20
const GROW_SPELLS = {
  Bard: { c: [[1, 2], [4, 3], [10, 4]], p: [4,5,6,7,9,10,11,12,14,15,16,16,17,17,18,18,19,20,21,22] },
  Cleric: { c: [[1, 3], [4, 4], [10, 5]], p: [4,5,6,7,9,10,11,12,14,15,16,16,17,17,18,18,19,20,21,22] },
  Druid: { c: [[1, 2], [4, 3], [10, 4]], p: [4,5,6,7,9,10,11,12,14,15,16,16,17,17,18,18,19,20,21,22] },
  Sorcerer: { c: [[1, 4], [4, 5], [10, 6]], p: [2,4,6,7,9,10,11,12,14,15,16,16,17,17,18,18,19,20,21,22] },
  Warlock: { c: [[1, 2], [4, 3], [10, 4]], p: [2,3,4,5,6,7,8,9,10,10,11,11,12,12,13,13,14,14,15,15] },
  Wizard: { c: [[1, 3], [4, 4], [10, 5]], p: [4,5,6,7,9,10,11,12,14,15,16,16,17,18,19,21,22,23,24,25] },
  Paladin: { c: [], p: [2,3,4,5,6,6,7,7,9,9,10,10,11,11,12,12,14,14,15,15] },
  Ranger: { c: [], p: [2,3,4,5,6,6,7,7,9,9,10,10,11,11,12,12,14,14,15,15] },
  // not in the SRD (Eberron: Forge of the Artificer, 2025): numbers only, matched against the table on dnd-wiki.org
  // (8 Nov 2026), not the book; the same prepared counts as a Paladin
  Artificer: { c: [[1, 2], [10, 3], [14, 4]], p: [2,3,4,5,6,6,7,7,9,9,10,10,11,11,12,12,14,14,15,15] }
};
// 2014 class tables (numbers only, as the 2014 rules count them): cantrips known [from level, count], and either
// spells known by class level 1–20 (k) or prepared spells worked out (prep: the ability modifier + the class level,
// halved for a Paladin, at least 1, from level `from`). Why both: on the 2014 rules bards, sorcerers, warlocks and
// rangers learn a fixed number of spells, while clerics, druids, wizards and paladins prepare by a formula.
const GROW_SPELLS_2014 = {
  Bard: { c: [[1, 2], [4, 3], [10, 4]], k: [4,5,6,7,8,9,10,11,12,14,15,15,16,18,19,19,20,22,22,22] },
  Cleric: { c: [[1, 3], [4, 4], [10, 5]], prep: { ab: 'wis', from: 1 } },
  Druid: { c: [[1, 2], [4, 3], [10, 4]], prep: { ab: 'wis', from: 1 } },
  Sorcerer: { c: [[1, 4], [4, 5], [10, 6]], k: [2,3,4,5,6,7,8,9,10,11,12,12,13,13,14,14,15,15,15,15] },
  Warlock: { c: [[1, 2], [4, 3], [10, 4]], k: [2,3,4,5,6,7,8,9,10,10,11,11,12,12,13,13,14,14,15,15] },
  Wizard: { c: [[1, 3], [4, 4], [10, 5]], prep: { ab: 'int', from: 1 } },
  Paladin: { c: [], prep: { ab: 'cha', from: 2, half: true } },
  Ranger: { c: [], k: [0,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11] },
  // Tasha's / Eberron artificer: INT modifier + half the artificer level (rounded down), at least 1, from level 1
  Artificer: { c: [[1, 2], [10, 3], [14, 4]], prep: { ab: 'int', from: 1, half: true } }
};
// The third casters (numbers only: these subclasses aren't in the SRD), by Fighter or Rogue level 1–20: the same
// counts on both rules editions; spells known on the 2014 rules, prepared on the 2024 rules. Why by subclass: the
// class itself casts nothing, so the subclass the player chose on D&D Beyond (DATA.classes[].sub) decides.
const GROW_THIRD = [0,0,3,4,4,4,5,6,6,7,8,8,9,10,10,11,11,11,12,13];
const GROW_SPELLS_SUB = {
  'Eldritch Knight': { cls: 'Fighter', c: [[3, 2], [10, 3]], k: GROW_THIRD },
  'Arcane Trickster': { cls: 'Rogue', c: [[3, 3], [10, 4]], k: GROW_THIRD }
};
const growCant = (t, lv) => t.c.reduce((n, [from, c]) => (lv >= from ? c : n), 0);
const growPrep = (t, lv) => (lv >= 1 ? t.p[Math.min(20, lv) - 1] : 0);
const growByLv = (arr, lv) => (lv >= 1 ? arr[Math.min(20, lv) - 1] : 0);
// The spell table for class k (a growBase entry: its name, rules edition and subclass), or null for a class that
// casts nothing: { c: cantrips as above, n(level) → spells known or prepared, kind: 'known' | 'prep' }
function growTable(k, add){
  const sub = GROW_SPELLS_SUB[k.sub];
  if (sub && sub.cls === k.name) return { c: sub.c, n: lv => growByLv(sub.k, lv), kind: k.ed === 2014 ? 'known' : 'prep' };
  if (k.ed !== 2014) { const t = GROW_SPELLS[k.name]; return t ? { c: t.c, n: lv => growPrep(t, lv), kind: 'prep' } : null; }
  const t = GROW_SPELLS_2014[k.name]; if (!t) return null;
  if (t.k) return { c: t.c, n: lv => growByLv(t.k, lv), kind: 'known' };
  const p = t.prep, m = growModAt(p.ab, add);
  // the modifier is today's plus what the plan's ASIs so far add to that ability (#22). growFacts keeps the "of today"
  // note while it is today's and an ASI is undecided; once the plan changes it, it says the plan's modifier instead
  return { c: t.c, n: lv => (lv < p.from ? 0 : Math.max(1, m + (p.half ? Math.floor(lv / 2) : lv))), kind: 'prep', ab: p.ab, mod: m };
}
// an ability's modifier with planned additions (add: {wis: 2}): today's, changed by what the higher score gives; an
// ASI raises a score to 20 at most (a score already over 20 stays as it is)
function growModAt(ab, add){
  const m = (D.mod || {})[ab] || 0, s = +((D.score || {})[ab]) || 10, b = (add && add[ab]) || 0;
  if (!b || s >= 20) return m;
  const to = Math.min(20, s + b); return m + Math.floor((to - 10) / 2) - Math.floor((s - 10) / 2);
}
// the subclass level when D&D Beyond's list doesn't say: 3 on the 2024 rules; on the 2014 rules some classes earlier
const growSubAt = k => (k.ed === 2014 ? ({ Cleric: 1, Sorcerer: 1, Warlock: 1, Druid: 2, Wizard: 2 })[k.name] || 3 : 3);
// Ability Score Improvement levels when D&D Beyond's list doesn't say (19 is the Epic Boon on the 2024 rules)
const growAsiAt = (k, lv) => [4, 8, 12, 16].includes(lv) || (lv === 19 && k.ed === 2014) || (k.name === 'Fighter' && (lv === 6 || lv === 14)) || (k.name === 'Rogue' && lv === 10);
// D&D Beyond's "choose a subclass" entries (2024 "<Class> Subclass", and the 2014 names)
const GROW_PICK = /(Subclass|Archetype|Arcane Tradition|Sacred Oath|Divine Domain|Otherworldly Patron|Sorcerous Origin|Primal Path|Bard College|Druid Circle|Monastic Tradition|Ranger Conclave)$/;
const GROW_ASI = /Ability Score Improvement$/, GROW_BOON = /^(\d+: )?Epic Boon$/, GROW_KEYF = /^(\d+: )?Extra Attack$/;
// a feature name without D&D Beyond's "8: " level prefix
const growName = n => String(n || '').replace(/^\d+:\s*/, '');

// ── The model ──────────────────────────────────────────────────────────────────────────────────────────────
// the character's classes as the tab counts them (next: null for data saved before the tab existed)
const growBase = () => DATA.classes.map(k => ({ name: k.name, level: +k.level || 0, sub: k.sub || null, ed: k.ed || 2024,
  hitDie: +k.hitDie || (GROW_SRD[k.name] || {}).hd || 8, next: Array.isArray(k.next) ? k.next : null }));
const growTotal = cls => cls.reduce((a, k) => a + k.level, 0);
const growPb = L => 2 + Math.floor((Math.max(1, L) - 1) / 4);
// extra hit points per level from feats and species (Tough, Dwarven Toughness)
const growHpPer = () => (DATA.mods || []).filter(m => m.type === 'bonus' && m.sub === 'hit-points-per-level' && !m.dice).reduce((a, m) => a + (+(m.fixed != null ? m.fixed : m.value) || 0), 0);
// One level more in class name, starting from cls (a list as growBase gives): what that level brings, and the list after it.
// pl: the plan so far on this pathway ({add: the abilities its earlier ASIs raise, open: an earlier ASI with no ability
// picked, chose: one with}), carried on in the step's own pl (#22)
function growStep(cls, name, pl){
  const after = cls.map(k => Object.assign({}, k));
  let k = after.find(x => x.name === name); const dip = !k;
  if (!k) { k = { name, level: 0, sub: null, ed: D.ed, hitDie: (GROW_SRD[name] || {}).hd || 8, next: null }; after.push(k); }
  k.level += 1;
  const to = k.level, L = growTotal(after), all = k.next ? k.next.filter(f => f.l === to) : null;
  const known = !!all;
  const asi = known ? (all.some(f => GROW_BOON.test(f.n)) ? 'boon' : all.some(f => GROW_ASI.test(f.n)) ? 'asi' : null)
    : dip ? null : growAsiAt(k, to) ? 'asi' : (to === 19 && k.ed !== 2014) ? 'boon' : null;
  const pick = !k.sub && (known ? all.some(f => GROW_PICK.test(f.n)) : !dip && to === growSubAt(k));
  const feats = known ? all.filter(f => !GROW_ASI.test(f.n) && !GROW_BOON.test(f.n) && !GROW_PICK.test(f.n)) : null;
  const avg = Math.max(1, k.hitDie / 2 + 1 + D.mod.con + growHpPer());
  // spell slots and Pact Magic before and after, by the multiclass rules (slotsFor, §2)
  const s0 = slotsFor(cls), s1 = slotsFor(after), slots = [];
  for (let i = 0; i < 9; i++) { const a = s0.slots[i] || 0, b = s1.slots[i] || 0; if (a !== b) slots.push([i + 1, a, b]); }
  const pk = p => (p ? p.n + '×' + p.lvl : ''), pact = pk(s0.pact) !== pk(s1.pact) ? [s0.pact, s1.pact] : null;
  // cantrips and spells known or prepared: the class table of its rules edition, or its third-caster subclass's
  // this level's ASI as planned: which abilities it raises (a feat raises none here), or still open
  const p0 = pl || { add: {}, open: false, chose: false }, p1 = { add: Object.assign({}, p0.add), open: p0.open, chose: p0.chose };
  if (asi === 'asi') { const mk = (S && S.plan) || {}, kk = name + '|' + to + '|', ad = mk[kk + 'asi'] === 'asi' ? planAbAdd(mk[kk + 'ab']) : {};
    if (mk[kk + 'asi'] === 'feat') p1.chose = true;
    else if (Object.keys(ad).length) { p1.chose = true; Object.keys(ad).forEach(a => { p1.add[a] = (p1.add[a] || 0) + ad[a]; }); }
    else p1.open = true; }
  // the level before counts with the plan so far, this level with this level's ASI too
  const t0 = growTable(k, p0.add), t = growTable(k, p1.add);
  const cant = t && growCant(t, to - 1) !== growCant(t, to) ? [growCant(t, to - 1), growCant(t, to)] : null;
  const prep = t && t0.n(to - 1) !== t.n(to) ? [t0.n(to - 1), t.n(to)] : null, spellKind = t ? t.kind : null;
  const prepAb = t && t.ab ? { ab: t.ab, mod: t.mod, plan: (p1.chose && !p1.open) || t.mod !== growModAt(t.ab, {}) } : null;
  const key = !!(asi || pick || (feats || []).some(f => GROW_KEYF.test(f.n)) || slots.some(([lv, a]) => !a) || (pact && (!pact[0] || pact[1].lvl > pact[0].lvl)) || dip);
  return { name, to, L, dip, known, feats, asi, pick, hp: avg, die: k.hitDie, pb: growPb(L) !== growPb(L - 1) ? [growPb(L - 1), growPb(L)] : null,
    slots, pact, cant, prep, spellKind, prepAb, key, ed: k.ed, after, pl: p1 };
}
// n levels following chooser(list) → the class name for the next level; stops at character level 20
function growPath(n, chooser){
  let cls = growBase(), pl = null; const steps = [];
  for (let i = 0; i < n && growTotal(cls) < 20; i++) { const st = growStep(cls, chooser(cls), pl); steps.push(st); cls = st.after; pl = st.pl; }
  return steps;
}
// The pathways: "all in" on each class the character has, and for a multiclass character the mix (each new level to
// the class that is lowest, the first listed on a tie). [{id, kind, cls?, steps}]
function growPaths(n){
  const base = growBase(), out = base.map(k => ({ id: 'all:' + k.name, kind: 'all', cls: k.name, steps: growPath(n, () => k.name) }));
  if (base.length > 1) out.push({ id: 'mix', kind: 'mix', steps: growPath(n, cls => cls.filter(k => base.some(b => b.name === k.name)).reduce((a, b) => (b.level < a.level ? b : a)).name) });
  return out;
}
// the ★ plan's path id, if it is still one of this character's pathways
const growPlanPath = paths => { const p = (S && S.plan && S.plan.path) || ''; return paths.find(x => x.id === p) || null; };
// this device's look-ahead (3, 4 or 5 levels)
const growN = () => ([3, 4, 5].includes(ui.growN) ? ui.growN : 3);

// ── Drawing ────────────────────────────────────────────────────────────────────────────────────────────────
// the plan's marks for one level: {asi, feat, sub, aim} (strings, '' for none)
const growMarks = st => { const p = (S && S.plan) || {}, k = st.name + '|' + st.to + '|';
  return { asi: p[k + 'asi'] || '', ab: p[k + 'ab'] || '', feat: p[k + 'feat'] || '', sub: p[k + 'sub'] || '', aim: p[k + 'aim'] || '' }; };
// an ASI's planned abilities in words ("+2 Wisdom", "+1 Wisdom and +1 Charisma"); '' for none
const growAbTxt = v => { const a = planAb(v || ''); if (!a) return ''; const p = a.split('+');
  return p.length === 1 ? '{{sheet.grow.abTwo ability='+ABIL_NAME[p[0]]+'}}' : '{{sheet.grow.abOneOne ability='+ABIL_NAME[p[0]]+' ability2='+ABIL_NAME[p[1]]+'}}'; };
// the ASI chip: with its abilities when picked
const growAsiChip = m => (growAbTxt(m.ab) ? '{{sheet.grow.markAsiTo list='+growAbTxt(m.ab)+'}}' : '{{sheet.grow.markAsi}}');
// the marks as highlighted chips
function growChips(st){
  const m = growMarks(st), c = [];
  if (m.asi === 'asi') c.push(growAsiChip(m));
  if (m.asi === 'feat' || m.feat) c.push(m.feat ? '{{sheet.grow.markFeat name='+esc(m.feat)+'}}' : '{{sheet.grow.markFeatOpen}}');
  if (m.sub) c.push('{{sheet.grow.markSub name='+esc(m.sub)+'}}');
  if (m.aim) c.push('{{sheet.grow.markAim name='+esc(m.aim)+'}}');
  return c.length ? '<div class="growmarks">'+c.map(x => '<span class="chip growmark">'+x+'</span>').join('')+'</div>' : '';
}
// a level's spell slot and Pact Magic changes as lines (none when nothing changes)
const growPactTxt = p => (p ? '{{sheet.grow.pactSlots n='+p.n+' level='+ORD(p.lvl)+'}}' : '{{sheet.grow.none}}');
const growSpellTxt = st => [].concat(st.slots.length ? ['{{sheet.grow.slots list='+st.slots.map(([lv, a, b]) => '{{sheet.grow.slotLine level='+ORD(lv)+' from='+a+' to='+b+'}}').join(', ')+'}}'] : [],
  st.pact ? ['{{sheet.grow.pact from='+growPactTxt(st.pact[0])+' to='+growPactTxt(st.pact[1])+'}}'] : []);
// the facts of one level as list items: hit points, proficiency, slots, cantrips, prepared spells
function growFacts(st){
  const li = [], con = D.mod.con + growHpPer();
  li.push('{{sheet.grow.hp hp='+st.hp+' die='+('d'+st.die)+' con='+sgn(con)+'}}');
  if (st.pb) li.push('{{sheet.grow.pb from='+sgn(st.pb[0])+' to='+sgn(st.pb[1])+'}}');
  li.push(...growSpellTxt(st));
  if (st.cant) li.push('{{sheet.grow.cantrips from='+st.cant[0]+' to='+st.cant[1]+'}}');
  // 2014 prepared casters: the count uses today's modifier, so say which and that raising it adds more (Menno's go, 9 Nov);
  // once the plan's ASIs say their abilities (#22), the planned modifier, without the note
  if (st.prep) li.push(st.spellKind === 'known' ? '{{sheet.grow.known from='+st.prep[0]+' to='+st.prep[1]+'}}'
    : st.prepAb && st.prepAb.plan ? '{{sheet.grow.preparedPlan from='+st.prep[0]+' to='+st.prep[1]+' ability='+ABIL_NAME[st.prepAb.ab]+' mod='+sgn(st.prepAb.mod)+'}}'
    : st.prepAb ? '{{sheet.grow.preparedMod from='+st.prep[0]+' to='+st.prep[1]+' ability='+ABIL_NAME[st.prepAb.ab]+' mod='+sgn(st.prepAb.mod)+'}}'
    : '{{sheet.grow.prepared from='+st.prep[0]+' to='+st.prep[1]+'}}');
  return '<ul class="growfacts">'+li.map(x => '<li>'+x+'</li>').join('')+'</ul>';
}
// one level, in full: facts, choices, the features with their texts (tap to read); edit: the plan's fields under it
function growStepHtml(st, edit){
  const rows = [];
  if (st.asi) rows.push('<div class="growpick"><b>'+(st.asi === 'boon' ? '{{sheet.grow.boon}}' : '{{sheet.grow.asi}}')+'</b><p>'+(st.asi === 'boon' ? '{{sheet.grow.boonWhy}}' : '{{sheet.grow.asiWhy}}')+'</p></div>');
  if (st.pick) rows.push('<div class="growpick"><b>{{sheet.grow.pick}}</b><p>{{sheet.grow.pickWhy cls='+esc(st.name)+'}}</p></div>');
  if (st.dip) { const s = GROW_SRD[st.name];
    rows.push('<div class="growpick"><b>{{sheet.grow.dipLevel1}}</b><p>'+(s ? esc(growL1(st.name)) : '{{sheet.grow.dipUnknown}}')+'</p>'+(s && s.prof ? '<p class="small muted">{{sheet.grow.dipProf list='+esc(s.prof)+'}}</p>' : '')+'</div>'); }
  // each feature gained here carries a small "+ new" marker (#198 item 19)
  (st.feats || []).forEach(f => rows.push('<details class="tr growf"><summary><span class="trn">'+esc(growName(f.n))+'</span><span class="newmk">{{sheet.grow.newMark}}</span>'+(f.s ? '<span class="tag">{{sheet.grow.subTag}}</span>' : '')+'<span class="chev" aria-hidden="true"></span></summary>'
    + '<div class="trbody">'+(f.t ? esc(fillTpl(f.t, st.to)) : '{{sheet.grow.noText}}')+'</div></details>'));
  if (!st.known && !st.dip) rows.push('<p class="small muted growno">{{sheet.grow.noNames}}</p>');
  else if (st.known && !rows.length) rows.push('<p class="small muted growno">{{sheet.grow.noFeatures}}</p>');
  return '<li class="pstep growstep'+(st.key ? ' goal' : '')+'"><div class="plv">{{sheet.grow.level level='+st.L+'}}'+(st.key ? ' <span class="chip brass">{{sheet.grow.keyStep}}</span>' : '')+'</div>'
    + '<div class="pcls">'+classEmo(st.name)+' '+esc(st.name)+' '+(st.dip ? '1' : (st.to - 1)+' → '+st.to)+'</div>'
    + growChips(st) + growFacts(st) + rows.join('') + (edit ? growEdit(st) : '') + '</li>';
}
// the plan's fields for one level (the owner's own sheet): ASI or feat, which feat, the subclass, what to aim for.
// Text fields save when they change (Enter or leaving the field); growOpen keeps this level's box open on repaint.
let growOpen = '';
function growEdit(st){
  const m = growMarks(st), k = st.name + '|' + st.to + '|', open = growOpen === k;
  const field = (kind, ph, max, v, list) => '<label class="growfield"><span class="small muted">'+ph+'</span><input type="text" data-gmark="'+esc(k + kind)+'" maxlength="'+max+'" value="'+esc(v)+'"'+(list ? ' list="growaims"' : '')+' autocomplete="off"></label>';
  return '<details class="growedit"'+(open ? ' open' : '')+' data-gk="'+esc(k)+'"><summary>{{sheet.grow.editPicks}}</summary><div class="growform">'
    + (st.asi ? '<div class="seg growseg" role="group" aria-label="{{attr:sheet.grow.asiOrFeat}}">'
      + [['asi', '{{sheet.grow.optAsi}}'], ['feat', '{{sheet.grow.optFeat}}']].map(([v, t]) => '<button type="button" data-act="gmark" data-k="'+esc(k + 'asi')+'" data-v="'+v+'" aria-pressed="'+(m.asi === v)+'">'+t+'</button>').join('') + '</div>'
      + (m.asi === 'asi' ? growAbPick(k, m.ab) : '')
      + field('feat', '{{sheet.grow.whichFeat}}', PLAN_MAX.t, m.feat) : '')
    + (st.pick ? field('sub', '{{sheet.grow.whichSub}}', PLAN_MAX.t, m.sub) : '')
    + field('aim', '{{sheet.grow.aimFor}}', PLAN_MAX.aim, m.aim, true)
    + '</div></details>';
}
// which abilities an ASI raises: one list, +2 to one first, then +1 to two (no half-picked state); saved on change
function growAbPick(k, v){
  const cur = planAb(v || '') || '', o = (val, t) => '<option value="'+val+'"'+(cur === val ? ' selected' : '')+'>'+t+'</option>';
  const pairs = []; ABIL.forEach((a, i) => ABIL.slice(i + 1).forEach(b => pairs.push(a + '+' + b)));
  return '<label class="growfield"><span class="small muted">{{sheet.grow.whichAbility}}</span><select data-gmark="'+esc(k + 'ab')+'">'
    + o('', '{{sheet.grow.abOpen}}')
    + '<optgroup label="{{attr:sheet.grow.abTwoGroup}}">'+ABIL.map(a => o(a, growAbTxt(a))).join('')+'</optgroup>'
    + '<optgroup label="{{attr:sheet.grow.abOneOneGroup}}">'+pairs.map(p => o(p, growAbTxt(p))).join('')+'</optgroup></select></label>';
}
// one pathway as a short list (one line per level), with its ★
function growPathHtml(p, mine){
  const title = p.kind === 'mix' ? '{{sheet.grow.mix}}' : '{{sheet.grow.allIn cls='+esc(p.cls)+'}}';
  const line = st => { const bits = [].concat(st.asi ? [st.asi === 'boon' ? '{{sheet.grow.boonShort}}' : '{{sheet.grow.asiShort}}'] : [], st.pick ? ['{{sheet.grow.pickShort}}'] : [],
      (st.feats || []).map(f => '<span class="growgain"><span class="newmk" aria-hidden="true">+</span>'+esc(growName(f.n))+'</span>'), st.slots.length ? ['{{sheet.grow.slotsShort}}'] : []);
    return '<li><span class="growlv">{{sheet.grow.level level='+st.L+'}}</span> '+classEmo(st.name)+' '+esc(st.name)+' '+st.to+(bits.length ? ': '+bits.join(', ') : '')+growChips(st)+'</li>'; };
  const end = p.steps.length ? p.steps[p.steps.length - 1] : null;
  const star = VIEW ? '' : '<button type="button" class="favbtn growstar'+(mine ? ' on' : '')+'" data-act="gstar" data-p="'+esc(p.id)+'" aria-pressed="'+mine+'" aria-label="'+(mine ? '{{attr:sheet.grow.unstar}}' : '{{attr:sheet.grow.star}}')+'">'+(mine ? '★' : '☆')+'</button>';
  return '<div class="growpath'+(mine ? ' mine' : '')+'" data-path="'+esc(p.id)+'"><div class="growpathhead"><h3>'+title+'</h3>'+(mine ? '<span class="chip brass">{{sheet.grow.myPlan}}</span>' : '')+star+'</div>'
    + (p.kind === 'mix' ? '<p class="small muted">{{sheet.grow.mixWhy}}</p>' : '')
    + '<ol class="growlines">'+p.steps.map(line).join('')+'</ol>'
    + (end ? '<p class="small muted">{{sheet.grow.ends classes='+esc(end.after.map(k => k.name+' '+k.level).join(' / '))+' level='+end.L+' pb='+sgn(growPb(end.L))+'}}</p>' : '') + '</div>';
}
// the "Dip into another class" card: every SRD class the character doesn't have, whether they may take it, what level 1 gives
function growDipHtml(){
  const have = DATA.classes.map(k => k.name), sc = D.score;
  const needTxt = need => need.map(g => g.map(a => a.toUpperCase()).join(' {{sheet.grow.or}} ')+' 13').join(' {{sheet.grow.and}} ');
  const meets = need => need.every(g => g.some(a => (sc[a] || 0) >= 13));
  // the current classes' own prerequisites (multiclassing needs both)
  const own = have.filter(n => GROW_NEED[n] && !meets(GROW_NEED[n]));
  const ownNote = own.length ? '<p class="small growwarn">{{sheet.grow.dipLeave need='+esc(own.map(n => n+': '+needTxt(GROW_NEED[n])).join('; '))+'}}</p>' : '';
  const unknownOwn = have.filter(n => !GROW_NEED[n]);
  const scores = need => need.map(g => g.map(a => a.toUpperCase()+' '+(sc[a] || 0)).join(', ')).join(', ');
  const rows = Object.keys(GROW_SRD).filter(n => !have.includes(n)).map(n => {
    const s = GROW_SRD[n], ok = meets(s.need) && !own.length, avg = Math.max(1, s.hd / 2 + 1 + D.mod.con + growHpPer());
    const st = growStep(growBase(), n);
    const spell = growSpellTxt(st);
    // what's missing: this class's unmet groups, and the current classes' (the same ability only once)
    const miss = [...new Map(s.need.concat(...own.map(o => GROW_NEED[o])).filter(g => !g.some(a => (sc[a] || 0) >= 13)).map(g => [g.join(), g])).values()];
    return '<details class="tr growdip"><summary><span class="trn">'+classEmo(n)+' '+esc(n)+'</span><span class="chip '+(ok ? '' : 'warn')+'">'+(ok ? '{{sheet.grow.dipOk}}' : '{{sheet.grow.dipNeeds need='+needTxt(miss)+'}}')+'</span><span class="chev" aria-hidden="true"></span></summary>'
      + '<div class="trbody"><p>{{sheet.grow.dipGives text='+esc(growL1(n))+'}}</p>'+(s.prof ? '<p>{{sheet.grow.dipProf list='+esc(s.prof)+'}}</p>' : '')
      + '<p>{{sheet.grow.dipHd die='+('d'+s.hd)+' hp='+avg+'}}</p>'+spell.map(x => '<p>'+x+'</p>').join('')
      + '<p class="small muted">{{sheet.grow.dipYours scores='+scores(s.need)+'}}</p></div></details>';
  });
  return '<section class="card growcard"><h2><span class="emo" aria-hidden="true">🧭</span>{{sheet.grow.dipTitle}}</h2>'
    + '<p>{{sheet.grow.dipIntro rules='+(D.ed === 2014 ? '2014' : '2024')+'}}</p>'+ownNote
    + (unknownOwn.length ? '<p class="small muted">{{sheet.grow.dipUnknownOwn list='+esc(unknownOwn.join(', '))+'}}</p>' : '')
    + '<div class="trlist">'+rows.join('')+'</div>'
    + (D.ed === 2014 ? '<p class="small muted">{{sheet.grow.dip2014}}</p>' : '') + '</section>';
}
// The whole tab.
function growHtml(){
  const n = growN(), base = growBase(), L = growTotal(base), left = Math.max(0, 20 - L);
  const old = base.some(k => !k.next);
  const seg = '<div class="growahead"><span class="small muted" id="growaheadl">{{sheet.grow.lookAhead}}</span><div class="seg growseg" role="group" aria-labelledby="growaheadl">'
    + [3, 4, 5].map(v => '<button type="button" data-act="grown" data-n="'+v+'" aria-pressed="'+(n === v)+'">{{sheet.grow.nLevels n='+v+'}}</button>').join('') + '</div></div>';
  const paths = left ? growPaths(n) : [], plan = growPlanPath(paths);
  // the plan's next level, in one line
  let next = '';
  if (plan && plan.steps.length) { const st = plan.steps[0], m = growMarks(st), bits = [m.asi === 'asi' ? growAsiChip(m) : '', m.feat ? esc(m.feat) : m.asi === 'feat' ? '{{sheet.grow.markFeatOpen}}' : '', m.sub ? esc(m.sub) : '', m.aim ? esc(m.aim) : ''].filter(Boolean);
    if (!bits.length) bits.push(...(st.asi ? ['{{sheet.grow.asiShort}}'] : []), ...(st.feats || []).slice(0, 2).map(f => esc(growName(f.n))));
    next = '<p class="grownext"><b>{{sheet.grow.next cls='+esc(st.name)+' level='+st.to+'}}</b>'+(bits.length ? ' '+bits.join(', ') : '')+'</p>'; }
  const top = '<section class="card growcard growtop"><h2><span class="emo" aria-hidden="true">📈</span>{{sheet.grow.title}}</h2>'
    + '<p>{{sheet.grow.now level='+L+' classes='+esc(D.line)+'}}</p>' + next
    // a shared sheet's viewer can't ★ (growPathHtml leaves the stars out), so their intro doesn't invite it
    + (left ? '<p class="small muted">'+(VIEW ? '{{sheet.grow.introView}}' : '{{sheet.grow.intro}}')+'</p>' + seg : '<p>{{sheet.grow.top}}</p>') + '</section>';
  const hint = old ? '<section class="card growcard"><p class="small" style="margin:0">{{sheet.grow.syncHint}}</p></section>' : '';
  const foot = '<section class="card growcard growfoot"><p class="small muted">{{sheet.grow.foot}}</p></section>';
  if (!left) return top + foot;
  const due = base.filter(k => !k.sub && k.level >= growSubAt(k) && !(k.next || []).some(f => GROW_PICK.test(f.n)));
  const dueNote = due.length ? '<section class="card growcard"><p style="margin:0">{{sheet.grow.pickNow list='+esc(due.map(k => k.name).join(', '))+'}}</p></section>' : '';
  // with a plan: its levels in full, editable; without: each class's next levels in full
  const aims = [...new Set((DATA.spells || []).map(s => s.name).concat((DATA.actions || []).map(a => a.name)))].filter(Boolean).slice(0, 200);
  const list = '<datalist id="growaims">'+aims.map(a => '<option value="'+esc(a)+'"></option>').join('')+'</datalist>';
  const detail = plan
    ? '<section class="card growcard growplan"><div class="cardhead"><h2><span class="emo" aria-hidden="true">⭐</span>{{sheet.grow.myPlan}}: '+(plan.kind === 'mix' ? '{{sheet.grow.mix}}' : '{{sheet.grow.allIn cls='+esc(plan.cls)+'}}')+'</h2></div>'
      + '<p class="small muted">'+(VIEW ? '{{sheet.grow.planView}}' : '{{sheet.grow.planHow}}')+'</p><ol class="plan">'+plan.steps.map(st => growStepHtml(st, !VIEW)).join('')+'</ol>'+(VIEW ? '' : list)+'</section>'
    : base.map(k => { const p = paths.find(x => x.id === 'all:' + k.name); if (!p || !p.steps.length) return '';
        return '<section class="card growcard"><h2><span class="emo" aria-hidden="true">'+classEmo(k.name)+'</span>{{sheet.grow.classCard cls='+esc(k.name)+' from='+k.level+' to='+p.steps[p.steps.length - 1].to+'}}</h2>'
          + (base.length > 1 ? '<p class="small muted">{{sheet.grow.ifAllIn cls='+esc(k.name)+'}}</p>' : '')
          + '<ol class="plan">'+p.steps.map(st => growStepHtml(st, false)).join('')+'</ol></section>'; }).join('');
  const ordered = plan ? [plan].concat(paths.filter(p => p !== plan)) : paths;
  const pathCard = '<section class="card growcard"><h2><span class="emo" aria-hidden="true">🛤️</span>{{sheet.grow.paths}}</h2><p class="small muted">'+(VIEW ? '{{sheet.grow.pathsIntroView n='+n+'}}' : '{{sheet.grow.pathsIntro n='+n+'}}')+'</p>'
    + ordered.map(p => growPathHtml(p, p === plan)).join('') + '</section>';
  return top + hint + dueNote + detail + pathCard + growDipHtml() + foot;
}
// The tab's panel builder (CORE_PANELS, §13): built only when the tab is open; otherwise left empty and marked dirty,
// and showTab / placePeek (§14, §15) build it when it comes into view.
let growDirty = false;
function growPanel(){
  if (ui.tab !== 'grow') { growDirty = true; return ''; }
  growDirty = false; return growHtml();
}
// (Re)build the tab in place: drawn, linked (glossary terms) and decorated like render() does for every panel
function paintGrow(){
  const el = document.querySelector('.panel[data-panel="grow"]'); if (!el) return;
  growDirty = false;
  const y = window.scrollY;
  try { el.innerHTML = growHtml(); }
  catch (err) { try { console.error('panel grow', err); } catch (_) {} el.innerHTML = '<section class="card"><p class="small muted" style="margin:0">{{sheet.page.panelFailed}}</p></section>'; }
  markText(el); applySecOrder(el);
  if (Math.abs(window.scrollY - y) > 1) window.scrollTo({ top: y });
}
// the tracker came in from another device (or, on a shared sheet, the owner's): the plan may have changed
let growSeen = '';
function growRemote(){
  const now = JSON.stringify((S && S.plan) || {}); if (now === growSeen) return; growSeen = now;
  if (growDirty) return;
  if (document.querySelector('.panel[data-panel="grow"]') && (ui.tab === 'grow' || document.querySelector('.panel.peek[data-panel="grow"]'))) paintGrow(); else growDirty = true;
}
// ── The plan: changes ──────────────────────────────────────────────────────────────────────────────────────
// set one plan entry (k, v: a string) through keepPlan's rules, save the tracker (it merges and syncs, §3), repaint
function growSet(k, v){
  if (VIEW || !S) return;
  const val = String(v == null ? '' : v).trim();
  // a full plan (PLAN_MAX.n marks with text) takes no new mark: a short note says so (cleared ones make room by themselves)
  if (!planRoom(S.plan, k, val)) { growNote('{{plain:sheet.grow.planFull n='+PLAN_MAX.n+'}}'); paintGrow(); return; }
  // the new entry counts as the newest change, so the cut (keepPlan) never drops it in favour of an older one
  const next = keepPlan(Object.assign({}, S.plan, { [k]: val }), Object.assign({}, S.at, { ['plan.' + k]: Number.MAX_SAFE_INTEGER }));
  if (!(k in next) && !(k in (S.plan || {}))) return;   // refused (an unknown key, a level already reached): nothing changes
  S.plan = next; growSeen = JSON.stringify(S.plan); save(); paintGrow();
}
// a short note at the bottom of the screen (4 s)
function growNote(t){
  const n = document.createElement('div'); n.className = 'toast'; n.setAttribute('role', 'status'); n.textContent = t;
  document.body.appendChild(n); setTimeout(() => n.remove(), 4000);
}
// ★ a pathway: it becomes the plan; ★ the plan again: no plan
function growStar(id){ growSet('path', ((S.plan || {}).path || '') === id ? '' : id); }
// a two-way choice on a level (ASI or feat): pressing the chosen one again clears it
function growMark(k, v){ const cur = (S.plan || {})[k] || ''; growOpen = k.replace(/[^|]*$/, ''); growSet(k, cur === v ? '' : v); }
// the text fields: saved when they change (Enter or leaving the field)
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset || !t.dataset.gmark) return;
  if (VIEW) return;
  growOpen = t.dataset.gmark.replace(/[^|]*$/, ''); growSet(t.dataset.gmark, t.value);
});
document.addEventListener('keydown', e => { const t = e.target; if (e.key === 'Enter' && t && t.dataset && t.dataset.gmark) { e.preventDefault(); t.blur(); } });
// remember which level's box is open, so a repaint keeps it open
document.addEventListener('toggle', e => { const d = e.target; if (d && d.classList && d.classList.contains('growedit')) { if (d.open) growOpen = d.dataset.gk; else if (growOpen === d.dataset.gk) growOpen = ''; } }, true);
