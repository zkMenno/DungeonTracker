// Builds server/pb_hooks/srd_names.json: the names of everything in the SRD (5.1 for the 2014 rules, 5.2 for the 2024
// rules; both CC-BY-4.0), for the owner-only rules text on shared sheets (#32, server/rules_text.go). A viewer who
// isn't the sheet's owner gets D&D Beyond's text only for what is named here; everything else from a paid book is
// replaced on the server by "Rules text shows only to the sheet's owner." Names only, no rules text.
// Why a name list: the stored sheet (characters.data, src/engine/01-model.js compact) keeps names and texts but not
// D&D Beyond's source books, so the name is what the server can check. Class features are kept per class and edition,
// subclass features per subclass (only the SRD's one subclass per class), so a paid subclass's feature with the same
// name as an SRD one ("Spellcasting" of an Eldritch Knight) still counts as paid.
// Names are stored normalised (norm below; the same rule as normName in server/rules_text.go): lower case, curly
// apostrophes straight, spaces squeezed, a trailing "(…)" left out ("Action Surge (2 uses)" → "action surge").
// Source: 5e-bits/5e-database (github.com/5e-bits/5e-database, src/2014/en and src/2024/en), plus data/items.json's names.
// usage: git clone --depth 1 https://github.com/5e-bits/5e-database /tmp/5e-database
//        node tools/srd-names.js /tmp/5e-database
'use strict';
const fs = require('fs'), path = require('path');
const root = process.argv[2];
if (!root) { console.error('usage: node tools/srd-names.js <5e-database checkout>'); process.exit(1); }
const J = (ed, f) => JSON.parse(fs.readFileSync(path.join(root, 'src', ed, 'en', '5e-SRD-' + f + '.json'), 'utf8'));
const norm = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().replace(/(\s*\([^()]*\))+$/, '').trim();
// D&D Beyond names the 2014 SRD subclasses in full ("Path of the Berserker"); the 5.1 list has the short names
// (🟡 D&D Beyond's names as its 2014 sheets show them)
const SUB_2014 = { Berserker: 'Path of the Berserker', Lore: 'College of Lore', Life: 'Life Domain', Land: 'Circle of the Land',
  Champion: 'Champion', 'Open Hand': 'Way of the Open Hand', Devotion: 'Oath of Devotion', Hunter: 'Hunter', Thief: 'Thief',
  Draconic: 'Draconic Bloodline', Fiend: 'The Fiend', Evocation: 'School of Evocation' };
const SUB_LIST = { '2014|Cleric|Domain Spells': 'Life Domain', '2014|Paladin|Oath Spells': 'Oath of Devotion' };
const out = { source: 'Names from the System Reference Document 5.1 and 5.2 by Wizards of the Coast LLC, CC-BY-4.0, via 5e-bits/5e-database. Built by tools/srd-names.js.',
  spells: new Set(), species: new Set(), items: new Set(), feats: new Set(), traits: new Set(), backgrounds: new Set(), monsters: new Set(), options: new Set(),
  classes: { 2014: {}, 2024: {} }, subclasses: { 2014: {}, 2024: {} } };
const add = (set, name) => { const n = norm(name); if (n) set.add(n); };
// a feature's name, and for "Fighting Style: Archery" also "fighting style" (the feature) and "archery" (the option)
const addFeature = (set, name) => { add(set, name); const m = String(name).match(/^([^:]+):\s*(.+)$/); if (m) { add(set, m[1]); add(out.options, m[2]); } };
for (const ed of ['2014', '2024']) {
  for (const x of J(ed, 'Spells')) add(out.spells, x.name);
  for (const x of J(ed, 'Equipment').concat(J(ed, 'Magic-Items'))) add(out.items, x.name);
  for (const x of J(ed, 'Feats')) { add(out.feats, x.name); add(out.options, x.name); }
  for (const x of J(ed, 'Traits')) addFeature(out.traits, x.name);
  // a species' traits count as SRD only on an SRD species (D&D Beyond's race.fullName: "Hill Dwarf", "Dragonborn"),
  // so a paid species' "Breath Weapon" or "Fey Ancestry" stays hidden (independent review, #32)
  for (const f of ed === '2014' ? ['Races', 'Subraces'] : ['Species']) for (const x of J(ed, f)) add(out.species, x.name);
  for (const x of J(ed, 'Backgrounds')) add(out.backgrounds, x.name);
  for (const x of J(ed, 'Monsters')) add(out.monsters, x.name);
  const subName = {}; for (const s of J(ed, 'Subclasses')) subName[s.index] = ed === '2014' ? (SUB_2014[s.name] || s.name) : s.name;
  for (const f of J(ed, 'Features')) {
    const cls = f.class && f.class.name; if (!cls) continue;
    // the 2014 list files a subclass's spell list under the class ("Domain Spells", "Oath Spells"): the SRD's own
    // subclass's only, or a paid Tempest Domain's list would pass as a Cleric feature (independent review, #32)
    const own = SUB_LIST[ed + '|' + cls + '|' + f.name];
    if (own) { const per = out.subclasses[ed][cls] = out.subclasses[ed][cls] || {}; addFeature(per[own] = per[own] || new Set(), f.name); continue; }
    if (f.subclass) { const sub = subName[f.subclass.index] || f.subclass.name;
      const per = out.subclasses[ed][cls] = out.subclasses[ed][cls] || {}; addFeature(per[sub] = per[sub] || new Set(), f.name); }
    else addFeature(out.classes[ed][cls] = out.classes[ed][cls] || new Set(), f.name);
    add(out.options, f.name);
  }
  // a subclass with no features of its own listed still counts as the SRD's (its name is what's checked)
  for (const s of J(ed, 'Subclasses')) { const cls = s.class.name, sub = subName[s.index]; const per = out.subclasses[ed][cls] = out.subclasses[ed][cls] || {}; per[sub] = per[sub] || new Set(); }
}
// and every item of the app's own book list (data/items.json, the ➕ Add item list and the DM's chests, #297): its
// source is the SRD 5.2.1 (CC-BY-4.0), which adds a few names the 5e-database lists lack (Airship, Spell Scroll,
// Level 2 to 9), so a chest can hold any item a player can add
for (const x of JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'items.json'), 'utf8')).items) add(out.items, x.n);
const sorted = s => [...s].sort();
const json = { source: out.source };
for (const k of ['spells', 'species', 'items', 'feats', 'traits', 'backgrounds', 'monsters', 'options']) json[k] = sorted(out[k]);
json.classes = {}; json.subclasses = {};
for (const ed of ['2014', '2024']) {
  json.classes[ed] = Object.fromEntries(Object.keys(out.classes[ed]).sort().map(c => [c, sorted(out.classes[ed][c])]));
  json.subclasses[ed] = Object.fromEntries(Object.keys(out.subclasses[ed]).sort().map(c => [c, Object.fromEntries(Object.keys(out.subclasses[ed][c]).sort().map(s => [s, sorted(out.subclasses[ed][c][s])]))]));
}
const file = path.join(__dirname, '..', 'server', 'pb_hooks', 'srd_names.json');
fs.writeFileSync(file, JSON.stringify(json) + '\n');
console.log(file, fs.statSync(file).size, 'bytes;', Object.entries(json).filter(([, v]) => Array.isArray(v)).map(([k, v]) => k + ' ' + v.length).join(', '));
