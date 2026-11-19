// Builds src/spell-areas.json: what map mode (phase 2, #255) needs to draw a spell on the board. For every SRD 5.2
// spell with an area or a summon: its shape and size (metres and feet), how the size grows with a higher slot, how long
// it lasts, concentration, whether it moves (with the caster, at the caster's command, or drifting), the save, difficult
// terrain, obscurement and light, and for summons the board facts of the creature (size, speed, HP or none, AC for the DM).
// Why a hand-checked table: the SRD 5.2 spell data (5e-bits, 2024 rules) carries the rules text but no area fields, so
// the shapes below were read off each spell's text by hand (19 Nov 2026). This script pulls the rest from the source
// (level, duration, concentration, the save named in the text, damage type) and refuses to write the file when the
// table and the source disagree: a spell missing from the SRD, a size the text doesn't mention, a higher-level size
// increase the table doesn't carry.
// Source: github.com/5e-bits/5e-database, src/2024/en/5e-SRD-Spells.json (MIT for the files, notice in
// web/licences/5e-database.txt), holding material from the System Reference Document 5.2 by Wizards of the Coast LLC,
// CC BY 4.0. Summon stat blocks that the SRD keeps under "Monsters" come from data/monsters-2024.json (tools/monsters.py).
// Only facts are kept (shapes, numbers), no rules text. Spells outside the SRD are left out on purpose (#255, ddb-terms).
// Keyed by the spell's name as D&D Beyond writes it (the sheet's spells carry a name but no id: src/engine/01-model.js
// spellDef); "aka" lists D&D Beyond's names where the SRD renamed a spell (Arcane Hand = Bigby's Hand).
// usage: node tools/spell-areas.js [path/to/5e-SRD-Spells.json]   (fetched from GitHub when not given); run from the
// repo root. Checked by tools/test/spell-areas.js.
//
// File format (src/spell-areas.json): {v, ed:'2024', source, units, spells: {name: entry}}. An entry:
//   lvl        spell level (0 cantrip)
//   area       {shape, m, ft, at, …}: shape sphere | cube | cone | line | cylinder | emanation | ring (a ringed wall);
//              m and ft hold the same sizes: r radius (sphere, cylinder, emanation from the creature's edge, ring),
//              side (cube), len (cone length and width at its end; line length), w (line width), h (cylinder, wall or
//              ring height). at: where it starts: point (a point in range), self (the caster), creature (a creature
//              the spell targets or touches), object, summon (around the spell's summon). flat: drawn on the ground
//              (a square, not a cube of air). wall: a wall the caster lays out (line or ring). count: how many of
//              them (Meteor Swarm 4, Fire Storm up to 10 cubes). panels: built from that many panels of size side
//              (Wall of Stone), placed by hand.
//   or         other areas the caster may pick instead (Wall of Fire's ring, Darkness on an object)
//   hit        a smaller area hit again and again inside the big one (Call Lightning's bolt)
//   grow       {m, ft}: added to the area's sizes for each slot level above lvl (Fog Cloud: r 6 m / 20 ft)
//   dur        how long it lasts in 6-second rounds (1 minute = 10); 0 instantaneous; null until dispelled, or special
//   conc       true when it needs concentration
//   follows    true when the area stays centred on its caster (Spirit Guardians) and moves with their token
//   moves      {by:'bonus'|'action'|'move', m, ft} (the
//              caster moves it that far with a bonus action, a Magic action, or as part of their own move),
//              {drift:true, m, ft} (moves that far away from the caster at the start of each of their turns),
//              {aim:'bonus'|'action'} (stays on the caster, re-aimed or cast again)
//   save       str | dex | con | int | wis | cha, the ability creatures in it save with (null: none)
//   dt         true when its ground is Difficult Terrain
//   ob         'light' | 'heavy': how obscured the area is
//   light      'bright' | 'dim' | 'darkness' (magical darkness)
//   hue        its damage type, for the effect's look (fire, cold, radiant, …), or fog for a cloud that deals none
//   sense      true for areas only the caster senses (Detect Magic): drawn faintly, never "save"
//   summon     {forms: [{name, mon?, size, hp, ac, speed: {m, ft}}], count?, countUp?, ends?}: the creatures it puts on
//              the board. mon: the monster book id (data/monsters-2024.json). hp: a number, null (no hit points:
//              intangible or invulnerable), {base, per, above} (base + per for each slot level above `above`),
//              'caster-max' (the caster's Hit Point maximum) or 'caster-half'. ac (for the DM's eyes only): a number,
//              {base, plusLevel:true} or null. speed: {walk, fly, swim, climb}. count: how many at the base level
//              ('ability' = the caster's spellcasting modifier); countUp: extra per slot level above lvl, or
//              {level: count}. ends: what ends it besides the spell: '0hp', 'dismissed', 'damage', 'distance'.
//   aka        D&D Beyond's names for it when they differ from the SRD's
'use strict';
const fs = require('fs'), path = require('path');

const M = ft => Math.round(ft * 0.3 * 100) / 100;   // the rules' metric: 5 ft = 1.5 m (M_PER_5FT, src/engine/03b-units.js)
const sz = o => { const m = {}, ft = {}; for (const [k, v] of Object.entries(o)) { ft[k] = v; m[k] = M(v); } return { m, ft }; };
// Shapes, sizes in feet as the rules write them.
const sph = (r, at = 'point') => ({ shape: 'sphere', ...sz({ r }), at });
const cube = (side, at = 'point') => ({ shape: 'cube', ...sz({ side }), at });
const sq = (side, at = 'point') => ({ shape: 'cube', ...sz({ side }), at, flat: true });   // "a 20-foot square" on the ground
const cone = (len, at = 'self') => ({ shape: 'cone', ...sz({ len }), at });
const line = (len, w, at = 'self') => ({ shape: 'line', ...sz({ len, w }), at });
const cyl = (r, h, at = 'point') => ({ shape: 'cylinder', ...sz({ r, h }), at });
const ema = (r, at = 'self') => ({ shape: 'emanation', ...sz({ r }), at });
const wall = (len, w, h) => ({ shape: 'line', ...sz({ len, w, h }), at: 'point', wall: true });
const ring = (r, h, w) => ({ shape: 'ring', ...sz(w ? { r, h, w } : { r, h }), at: 'point', wall: true });
const panels = (n, side) => ({ shape: 'cube', ...sz({ side }), at: 'point', panels: n });
const by = (how, ft) => ({ by: how, ...sz({ d: ft }) });
const drift = ft => ({ drift: true, ...sz({ d: ft }) });
const CASTER = 'follows';   // marker: the area stays centred on its caster (written as follows: true)
const spd = o => sz(o);   // speeds in feet → {m, ft}

// The table. a: area, plus or / hit / grow / moves / save (overrides the save read from the text) / terrain / obscure / hue /
// light / sense / summon / aka. `need`: the feet the text must mention (checked), when it differs from the area's.
const T = {
  'Acid Splash': { a: sph(5) },
  'Alarm': { a: cube(20) },
  'Animate Dead': { summon: { forms: [{ mon: 'skeleton' }, { mon: 'zombie' }], count: 1, countUp: 2, ends: ['0hp'] } },
  'Animate Objects': { summon: { forms: [{ name: 'Animated Object (Medium or smaller)', size: 'Medium', hp: 10, ac: 15, speed: spd({ walk: 30 }) },
    { name: 'Animated Object (Large)', size: 'Large', hp: 20, ac: 15, speed: spd({ walk: 30 }) },
    { name: 'Animated Object (Huge)', size: 'Huge', hp: 40, ac: 15, speed: spd({ walk: 30 }) }], count: 'ability', ends: ['0hp'] } },
  'Antilife Shell': { a: ema(10), moves: CASTER },
  'Antimagic Field': { a: ema(10), moves: CASTER },
  'Arcane Eye': { summon: { forms: [{ name: 'Arcane Eye', size: 'Tiny', hp: null, ac: null, speed: spd({ fly: 30 }) }] }, moves: by('bonus', 30) },
  'Arcane Hand': { aka: ["Bigby's Hand"], summon: { forms: [{ name: 'Arcane Hand', size: 'Large', hp: 'caster-max', ac: 20, speed: spd({ fly: 60 }) }], ends: ['0hp'] }, moves: by('bonus', 60), save: null },   // its saves depend on what the hand does
  'Arcane Sword': { aka: ["Mordenkainen's Sword"], summon: { forms: [{ name: 'Arcane Sword', size: 'Medium', hp: null, ac: null, speed: spd({ fly: 30 }) }] }, moves: by('bonus', 30) },
  'Aura of Life': { a: ema(30), moves: CASTER },
  'Black Tentacles': { aka: ["Evard's Black Tentacles"], a: sq(20), terrain: 'difficult' },
  'Blade Barrier': { a: wall(100, 5, 20), or: [ring(30, 20, 5)], terrain: 'difficult', need: [100, 60] },
  'Burning Hands': { a: cone(15) },
  'Call Lightning': { a: cyl(60, 10), hit: sph(5) },
  'Calm Emotions': { a: sph(20) },
  'Circle of Death': { a: sph(60) },
  'Cloudkill': { a: sph(20), moves: drift(10), obscure: 'heavy' },
  'Color Spray': { a: cone(15) },
  'Cone of Cold': { a: cone(60) },
  'Confusion': { a: sph(10), grow: sz({ r: 5 }) },
  'Conjure Animals': { a: ema(10, 'summon'), summon: { forms: [{ name: 'Pack of spirits', size: 'Large', hp: null, ac: null, speed: spd({ walk: 30 }) }] }, moves: by('move', 30), save: 'dex' },
  'Conjure Celestial': { a: cyl(10, 40), moves: by('move', 30), light: 'bright' },
  'Conjure Elemental': { a: ema(5, 'summon'), summon: { forms: [{ name: 'Elemental spirit', size: 'Large', hp: null, ac: null, speed: spd({}) }] } },
  'Conjure Fey': { summon: { forms: [{ name: 'Fey spirit', size: 'Medium', hp: null, ac: null, speed: spd({}) }] }, moves: by('bonus', 30) },
  'Conjure Minor Elementals': { a: ema(15), moves: CASTER, terrain: 'difficult' },
  'Conjure Woodland Beings': { a: ema(10), moves: CASTER },
  'Control Water': { a: cube(100) },
  'Create or Destroy Water': { a: cube(30), grow: sz({ side: 5 }) },
  'Create Undead': { summon: { forms: [{ mon: 'ghoul' }, { mon: 'ghast' }, { mon: 'wight' }, { mon: 'mummy' }], count: 3, countUp: { 7: 4, 8: 5, 9: 6 }, ends: ['0hp'] } },
  'Dancing Lights': { summon: { forms: [{ name: 'Light', size: 'Tiny', hp: null, ac: null, speed: spd({ fly: 60 }) }], count: 4 }, moves: by('bonus', 60), light: 'dim' },
  'Darkness': { a: sph(15), or: [ema(15, 'object')], light: 'darkness', obscure: 'heavy' },
  'Daylight': { a: sph(60), or: [ema(60, 'object')], light: 'bright' },
  'Delayed Blast Fireball': { a: sph(20) },
  'Detect Evil and Good': { a: ema(30), moves: CASTER, sense: true },
  'Detect Magic': { a: ema(30), moves: CASTER, sense: true },
  'Detect Poison and Disease': { a: ema(30), moves: CASTER, sense: true },
  "Dragon's Breath": { a: cone(15, 'creature') },
  'Druidcraft': { a: cube(5) },
  'Earthquake': { a: sph(100), terrain: 'difficult' },
  'Elementalism': { a: cube(5) },
  'Entangle': { a: sq(20), terrain: 'difficult' },
  'Faerie Fire': { a: cube(20) },
  'Faithful Hound': { aka: ["Mordenkainen's Faithful Hound"], summon: { forms: [{ name: 'Faithful Hound', size: 'Medium', hp: null, ac: null, speed: spd({ walk: 30 }) }], ends: ['distance'] }, moves: by('action', 30) },
  'Fear': { a: cone(30) },
  'Find Familiar': { summon: { forms: ['bat', 'cat', 'frog', 'hawk', 'lizard', 'octopus', 'owl', 'rat', 'raven', 'spider', 'weasel'].map(mon => ({ mon })), ends: ['0hp', 'dismissed'] } },
  'Find Steed': { summon: { forms: [{ name: 'Otherworldly Steed', size: 'Large', hp: { base: 5, per: 10, above: 0 }, ac: { base: 10, plusLevel: true }, speed: spd({ walk: 60, fly: 60 }), flyFrom: 4 }], ends: ['0hp'] } },
  'Fire Storm': { a: { ...cube(10), count: 10 } },
  'Fireball': { a: sph(20) },
  'Flame Strike': { a: cyl(10, 40) },
  'Flaming Sphere': { a: ema(5, 'summon'), summon: { forms: [{ name: 'Flaming Sphere', size: 'Medium', hp: null, ac: null, speed: spd({ walk: 30 }) }] }, moves: by('bonus', 30), light: 'bright' },
  'Floating Disk': { aka: ["Tenser's Floating Disk"], summon: { forms: [{ name: 'Floating Disk', size: 'Medium', hp: null, ac: null, speed: spd({}) }], ends: ['distance'] }, moves: { follows: true, ...sz({ d: 20 }) }, need: [3] },
  'Fog Cloud': { a: sph(20), grow: sz({ r: 20 }), obscure: 'heavy', hue: 'fog' },
  'Forcecage': { a: cube(20), or: [cube(10)], save: null },
  'Freezing Sphere': { aka: ["Otiluke's Freezing Sphere"], a: sph(60) },
  'Giant Insect': { summon: { forms: [{ name: 'Giant Insect', size: 'Large', hp: { base: 30, per: 10, above: 4 }, ac: { base: 11, plusLevel: true }, speed: spd({ walk: 40, climb: 40, fly: 40 }), note: 'fly: wasp only' }], ends: ['0hp'] } },
  'Globe of Invulnerability': { a: ema(10) },   // immobile: stays where it was cast
  'Glyph of Warding': { a: sph(20), or: [sph(5)], need: [20, 10] },   // the glyph (10 ft across), its explosion (20 ft radius)
  'Grease': { a: sq(10), terrain: 'difficult' },
  'Guardian of Faith': { a: ema(10, 'summon'), summon: { forms: [{ name: 'Guardian of Faith', size: 'Large', hp: null, ac: null, speed: spd({}) }] } },
  'Gust of Wind': { a: line(60, 10), moves: { aim: 'bonus' } },
  'Hallow': { a: sph(60) },
  'Hallucinatory Terrain': { a: cube(150) },
  'Holy Aura': { a: ema(30), moves: CASTER, save: null },   // the save is the attacker's, not the area's
  'Hypnotic Pattern': { a: cube(30) },
  'Ice Knife': { a: sph(5, 'creature') },
  'Ice Storm': { a: cyl(20, 40), terrain: 'difficult' },
  'Incendiary Cloud': { a: sph(20), moves: drift(10), obscure: 'heavy' },
  'Insect Plague': { a: sph(20), obscure: 'light', terrain: 'difficult' },
  'Lightning Bolt': { a: line(100, 5) },
  'Mage Hand': { summon: { forms: [{ name: 'Mage Hand', size: 'Tiny', hp: null, ac: null, speed: spd({ fly: 30 }) }], ends: ['distance'] }, moves: by('action', 30) },
  'Magic Circle': { a: cyl(10, 20) },
  'Major Image': { a: cube(20) },
  'Mass Cure Wounds': { a: sph(30) },
  'Meteor Swarm': { a: { ...sph(40), count: 4 } },
  'Minor Illusion': { a: cube(5) },
  'Mislead': { summon: { forms: [{ name: 'Illusory double', size: 'caster', hp: null, ac: null, speed: spd({}) }] }, moves: { by: 'action', twiceSpeed: true } },
  'Moonbeam': { a: cyl(5, 40), moves: by('action', 60), light: 'dim' },
  'Move Earth': { a: sq(40) },
  'Pass without Trace': { a: ema(30), moves: CASTER },
  'Phantasmal Force': { a: cube(10, 'creature') },
  'Phantom Steed': { summon: { forms: [{ mon: 'riding-horse', speed: spd({ walk: 100 }) }], ends: ['damage'] } },
  'Plant Growth': { a: sph(100), terrain: 'difficult' },
  'Prismatic Spray': { a: cone(60) },
  'Prismatic Wall': { a: wall(90, 0, 30), or: [sph(15)], light: 'bright', need: [90, 30] },
  'Private Sanctum': { aka: ["Mordenkainen's Private Sanctum"], a: cube(100), grow: sz({ side: 100 }) },
  'Programmed Illusion': { a: cube(30) },
  'Project Image': { summon: { forms: [{ name: 'Illusory copy', size: 'caster', hp: null, ac: null, speed: spd({}) }], ends: ['damage'] }, moves: { by: 'action', twiceSpeed: true } },
  'Purify Food and Drink': { a: sph(5) },
  'Reverse Gravity': { a: cyl(50, 100) },
  'Shatter': { a: sph(10) },
  'Silence': { a: sph(20) },
  'Silent Image': { a: cube(15), moves: { by: 'action', inRange: true } },
  'Simulacrum': { summon: { forms: [{ name: 'Simulacrum', size: 'caster', hp: 'caster-half', ac: null, speed: spd({}) }], ends: ['0hp'] } },
  'Sleep': { a: sph(5) },
  'Sleet Storm': { a: cyl(20, 40), obscure: 'heavy', terrain: 'difficult' },
  'Slow': { a: cube(40) },
  'Speak with Plants': { a: ema(30), moves: CASTER, sense: true },
  'Spike Growth': { a: sph(20), terrain: 'difficult' },
  'Spirit Guardians': { a: ema(15), moves: CASTER },
  'Spiritual Weapon': { summon: { forms: [{ name: 'Spiritual Weapon', size: 'Medium', hp: null, ac: null, speed: spd({ fly: 20 }) }] }, moves: by('bonus', 20) },
  'Stinking Cloud': { a: sph(20), obscure: 'heavy' },
  'Storm of Vengeance': { a: sph(300) },
  'Summon Dragon': { summon: { forms: [{ name: 'Draconic Spirit', size: 'Large', hp: { base: 50, per: 10, above: 5 }, ac: { base: 14, plusLevel: true }, speed: spd({ walk: 30, fly: 60, swim: 30 }) }], ends: ['0hp'] } },
  'Sunbeam': { a: line(60, 5), moves: { aim: 'action' }, light: 'bright' },
  'Sunburst': { a: sph(60) },
  'Symbol': { a: sph(60), or: [sph(5)], need: [60, 10], save: null },   // the save depends on the glyph chosen
  'Thunderwave': { a: cube(15, 'self') },
  'Tiny Hut': { aka: ["Leomund's Tiny Hut"], a: ema(10) },   // stays where it was cast
  'Tsunami': { a: wall(300, 50, 300), moves: drift(50) },
  'Unseen Servant': { summon: { forms: [{ name: 'Unseen Servant', size: 'Medium', hp: 1, ac: 10, speed: spd({ walk: 15 }) }], ends: ['0hp', 'distance'] }, moves: by('bonus', 15) },
  'Vitriolic Sphere': { a: sph(20) },
  'Wall of Fire': { a: wall(60, 1, 20), or: [ring(10, 20, 1)], need: [60, 20] },
  'Wall of Force': { a: panels(10, 10), or: [sph(10)], save: null },
  'Wall of Ice': { a: panels(10, 10), or: [sph(10)] },
  'Wall of Stone': { a: panels(10, 10) },
  'Wall of Thorns': { a: wall(60, 5, 10), or: [ring(10, 20, 5)], terrain: 'difficult', need: [60, 20] },
  'Web': { a: cube(20), obscure: 'light', terrain: 'difficult' },
  'Weird': { a: sph(30) },
  'Wind Wall': { a: wall(50, 1, 15) },
  'Zone of Truth': { a: sph(15) },
};
// Spells whose text names a size that is not an area to draw, left out on purpose (the test lists them too).
const LEFT_OUT = {
  'Creation': 'the size of the object made', 'Fabricate': 'the size of the material', 'Heroes\' Feast': 'the table',
  'Disintegrate': 'the part of a big object destroyed', 'Find Traps': 'senses, no area', 'Resilient Sphere': 'wraps one creature',
  'Forbiddance': 'up to 40,000 square feet, a building', 'Guards and Wards': 'a building', 'Mirage Arcane': 'a square mile',
  'Control Weather': '5 miles', 'Antipathy/Sympathy': 'a 200-foot cube or an object, a ward', 'Teleportation Circle': 'a portal for one turn',
};

const SAVE = { Strength: 'str', Dexterity: 'dex', Constitution: 'con', Intelligence: 'int', Wisdom: 'wis', Charisma: 'cha' };
const PER = { round: 1, minute: 10, hour: 600, day: 14400 };
function duration(s) {
  const t = String(s || '').toLowerCase(), m = t.match(/(\d+)\s*(round|minute|hour|day)/);
  if (m) return +m[1] * PER[m[2]];
  if (/instant/.test(t)) return 0;
  return null;   // until dispelled (or triggered), or special
}
function monsterForm(mons, f) {
  if (!f.mon) return f;
  const m = mons.find(x => x.i === f.mon);
  if (!m) return null;   // not in the SRD monster list (the familiar's Octopus): left out, said in the output
  const sp = {}; ((String(m.x || '').match(/^Speed ([^.\n]+)/) || [])[1] || '').split(',').forEach(p => {
    const q = p.trim().match(/^(walk|fly|swim|climb|burrow)?\s*(\d+) ft/); if (q) sp[q[1] || 'walk'] = +q[2]; });
  const size = String(m.s || '').split(' ')[0].replace(/^./, c => c.toUpperCase());
  return { name: m.n, mon: m.i, size, hp: m.hp, ac: m.ac, speed: f.speed || spd(sp) };
}

async function main() {
  const src = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
    : await (await fetch('https://raw.githubusercontent.com/5e-bits/5e-database/main/src/2024/en/5e-SRD-Spells.json')).json();
  const mons = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'monsters-2024.json'), 'utf8')).m;
  const srd = Object.fromEntries(src.map(s => [s.name, s])), errs = [], notes = [];
  // Every size increase the text gives for a higher slot must be in the table.
  for (const s of src) if (/(radius|Cube|size of the Cube)[^.]*increases? by \d+ feet|increase the size of the Cube by \d+ feet/i.test(s.higher_level || '')
    && T[s.name] && !T[s.name].grow) errs.push(s.name + ': the text grows the area at higher levels, the table has no grow');
  const out = {};
  for (const [name, t] of Object.entries(T).sort(([a], [b]) => a.localeCompare(b))) {
    const s = srd[name];
    if (!s) { errs.push(name + ': not in the SRD 5.2 spell list'); continue; }
    const text = (s.description + ' ' + (s.higher_level || '')).replace(/(\d)\s*-?\s*foot/g, '$1-foot').replace(/(\d)foot/g, '$1-foot');
    const feet = t.need || (t.a ? [Object.values(t.a.ft)[0]] : []);
    for (const f of feet) if (!new RegExp('\\b' + f + '[- ](foot|feet)|\\b' + f + ' feet|\\b' + f + '-foot').test(text)) errs.push(name + ': the text never says ' + f + ' feet');
    const sv = t.save !== undefined ? t.save : (() => { const m = s.description.match(/\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw/); return m ? SAVE[m[1]] : null; })();
    const e = { lvl: s.level };
    if (t.aka) e.aka = t.aka;
    if (t.a) e.area = t.a;
    if (t.or) e.or = t.or;
    if (t.hit) e.hit = t.hit;
    if (t.grow) e.grow = t.grow;
    e.dur = duration(s.duration);
    e.conc = !!s.concentration;
    e.save = t.sense ? null : sv;
    if (t.moves === CASTER) e.follows = true; else if (t.moves) e.moves = t.moves;
    if (t.terrain) e.dt = true;
    if (t.obscure) e.ob = t.obscure;
    for (const k of ['light', 'sense']) if (t[k]) e[k] = t[k];
    const dt = s.damage && s.damage.damage_type && s.damage.damage_type.index;
    if (t.hue || dt) e.hue = t.hue || dt;
    if (t.summon) {
      const forms = t.summon.forms.map(f => monsterForm(mons, f));
      t.summon.forms.forEach((f, i) => { if (!forms[i]) notes.push(name + ': ' + f.mon + ' is not in the SRD monster list, left out'); });
      e.summon = { ...t.summon, forms: forms.filter(Boolean) };
    }
    out[name] = e;
  }
  for (const n of Object.keys(LEFT_OUT)) if (!srd[n]) errs.push(n + ' (left out): not in the SRD 5.2 spell list');
  if (errs.length) { console.error('spell-areas: not written\n  ' + errs.join('\n  ')); process.exit(1); }
  const file = {
    v: 1, ed: '2024',
    source: 'Material from the System Reference Document 5.2 by Wizards of the Coast LLC, licensed CC BY 4.0 '
      + '(creativecommons.org/licenses/by/4.0). Areas read from the spell texts compiled by github.com/5e-bits/5e-database, '
      + 'copyright 2018-2020 Adrian Padua and Christopher Ward, MIT licence (notice: /licences/5e-database.txt). Made by tools/spell-areas.js.',
    units: 'm and ft hold the same sizes; 1.5 m = 5 ft as the rules books convert',
    spells: out,
  };
  fs.writeFileSync(path.join(__dirname, '..', 'src', 'spell-areas.json'), JSON.stringify(file, null, 1) + '\n');
  console.log('src/spell-areas.json: ' + Object.keys(out).length + ' spells (' + Object.values(out).filter(e => e.area).length + ' areas, '
    + Object.values(out).filter(e => e.summon).length + ' summons)' + (notes.length ? '\n  ' + notes.join('\n  ') : ''));
}
module.exports = { T, LEFT_OUT };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
