// Checks the art library's base pack prompts (data/art/base-prompts.json, made by tools/art/prompts.py; #279, spec in
// the project doc claude/art-library.md): every monster in both SRD books has exactly one prompt, the lengths stay
// within what an image API takes, every prompt carries the shared style, and no prompt, style or negative text names
// Wizards of the Coast, D&D Beyond, an artist, "in the style of", or a product-identity creature (none are in the SRD,
// and these words must never reach a generated image). Run: node tools/test/art-prompts.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let bad = 0;
const ok = (n, c, d) => { if (!c) bad = 1; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || d === undefined ? '' : '  → ' + JSON.stringify(d).slice(0, 400))); };
const read = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));

let P;
try { P = read('data/art/base-prompts.json'); } catch (e) { ok('data/art/base-prompts.json exists and parses', false, e.message); process.exit(1); }
const books = ['2014', '2024'].map(y => read('data/monsters-' + y + '.json').m);
const ids = new Set(books.flat().map(m => m.i));
const rows = P.prompts || [];
const byId = new Map(); const dup = [];
for (const r of rows) { if (byId.has(r.i)) dup.push(r.i); byId.set(r.i, r); }

ok('about 340–400 monsters (' + ids.size + ' in both books)', ids.size >= 340 && ids.size <= 400, ids.size);
ok('count field matches the prompts', P.count === rows.length, [P.count, rows.length]);
ok('every monster in both books has a prompt', [...ids].every(i => byId.has(i)), [...ids].filter(i => !byId.has(i)));
ok('no prompt for a monster that is in neither book', rows.every(r => ids.has(r.i)), rows.filter(r => !ids.has(r.i)).map(r => r.i));
ok('one prompt per monster (no duplicates)', dup.length === 0, dup);
ok('books field right for every monster', books.every((b, k) => b.every(m => (byId.get(m.i) || {}).books?.includes(['2014', '2024'][k]))));

ok('pack is "base"', P.pack === 'base', P.pack);
ok('style text set (40–1500 chars)', typeof P.style === 'string' && P.style.length >= 40 && P.style.length <= 1500, (P.style || '').length);
ok('style is painted with a dark round rim, three-quarter view (Menno, 19 Nov)', /painted/i.test(P.style) && /dark round rim/i.test(P.style) && /three-quarter/i.test(P.style));
ok('plain background for removal', /plain .*background/i.test(P.style) && /background/i.test(P.framing || ''));
ok('negative prompt set (20–600 chars) and bans text and watermarks', typeof P.negative === 'string' && P.negative.length >= 20 && P.negative.length <= 600 && /\btext\b/.test(P.negative) && /watermark/.test(P.negative));
ok('square size for a round token', P.size && P.size.w === P.size.h && P.size.w >= 512 && P.size.w <= 2048, P.size);
ok('licence line credits the SRD under CC BY 4.0', /System Reference Document/.test(P.lic || '') && /CC-BY-4\.0/.test(P.lic || ''));

const short = rows.filter(r => !r.desc || r.desc.length < 12 || r.desc.length > 300);
ok('every description 12–300 chars', short.length === 0, short.map(r => [r.i, (r.desc || '').length]));
const long = rows.filter(r => !r.prompt || r.prompt.length > 700);
ok('every prompt at most 700 chars', long.length === 0, long.map(r => [r.i, (r.prompt || '').length]));
ok('every prompt starts with the monster\'s name and ends with the shared style', rows.every(r => r.prompt.startsWith(r.n + ',') && r.prompt.endsWith(P.style)), rows.filter(r => !(r.prompt.startsWith(r.n + ',') && r.prompt.endsWith(P.style))).map(r => r.i));
const art = rows.filter(r => /\ba [aeiou]/i.test(r.desc));
ok('articles right ("an undead", not "a undead")', art.length === 0, art.map(r => r.desc));

// Words that must never reach a prompt: the owners, "in the style of" and artists, and product-identity creatures
// and names (Wizards' own, kept out of the SRD). Matched as whole words, case ignored.
const BANNED = ['wizards', 'wizards of the coast', 'wotc', 'hasbro', 'd&d', 'dnd', 'dungeons & dragons', 'dungeons and dragons',
  'd&d beyond', 'dndbeyond', 'forgotten realms', 'greyhawk', 'eberron', 'faerun', 'in the style of', 'style of', 'artstation', 'trending',
  'greg rutkowski', 'rutkowski', 'larry elmore', 'elmore', 'todd lockwood', 'wayne reynolds', 'tony diterlizzi', 'diterlizzi',
  'jeff easley', 'keith parkinson', 'clyde caldwell', 'brom', 'frazetta', 'tyler jacobson', 'magic: the gathering',
  'beholder', 'mind flayer', 'illithid', 'displacer beast', 'githyanki', 'githzerai', 'kuo-toa', 'slaad', 'umber hulk',
  'yuan-ti', 'carrion crawler', 'death tyrant', 'spectator', 'gauth', 'tiamat', 'bahamut', 'lolth', 'spider queen',
  'vecna', 'orcus', 'demogorgon', 'asmodeus', 'drizzt', 'elminster', 'strahd'];
const esc = s => s.replace(/[.*+?^${}()|[\]\\&:]/g, '\\$&');
const RE = new RegExp('(^|[^a-z])(' + BANNED.map(esc).join('|') + ')(?![a-z])', 'i');
const hits = [['style', P.style], ['negative', P.negative], ['framing', P.framing], ...rows.flatMap(r => [[r.i, r.prompt]])].filter(([, s]) => RE.test(s || ''));
ok('no banned word (owners, artists, "style of", product identity) in any prompt', hits.length === 0, hits.map(([k, s]) => k + ': ' + (s.match(RE) || [])[2]));
// the test's own list works (a check that can't fail checks nothing)
ok('banned-word check catches a planted name', RE.test('Beholder, a large aberration') && RE.test('in the style of someone') && !RE.test('Goblin, a small goblinoid humanoid'));

// ── NPCs (#293): data/art/npcs.json (tools/art/npcs.py) and the npcs block of tools/art/families.json ──────────────
// Menno's lists in #293, written out here so a role or stat block left out of the file fails the test.
const NPC_SRD = ['acolyte', 'archmage', 'assassin', 'bandit', 'bandit-captain', 'berserker', 'commoner', 'cultist', 'cult-fanatic',
  'cultist-fanatic', 'druid', 'gladiator', 'guard', 'guard-captain', 'knight', 'mage', 'noble', 'pirate', 'pirate-captain', 'priest',
  'priest-acolyte', 'scout', 'spy', 'thug', 'tough', 'tough-boss', 'tribal-warrior', 'veteran', 'warrior-infantry', 'warrior-veteran'];
const NPC_ROLES = ['innkeeper', 'barkeep', 'cook', 'blacksmith', 'merchant', 'shopkeeper', 'alchemist', 'apothecary', 'healer', 'sage',
  'librarian', 'scribe', 'wizards-apprentice', 'bard', 'entertainer', 'farmer', 'miner', 'fisher', 'hunter', 'woodcutter', 'sailor',
  'ship-captain', 'stable-hand', 'messenger', 'beggar', 'street-urchin', 'child', 'elder', 'town-crier', 'mayor', 'magistrate',
  'tax-collector', 'royal', 'courtier', 'servant', 'monk', 'hermit', 'fortune-teller', 'smuggler', 'fence', 'caravan-master'];
const SPECIES_2024 = ['aasimar', 'dragonborn', 'dwarf', 'elf', 'gnome', 'goliath', 'halfling', 'human', 'orc', 'tiefling'];
let NP;
try { NP = read('data/art/npcs.json'); } catch (e) { ok('data/art/npcs.json exists and parses (python3 tools/art/npcs.py)', false, e.message); process.exit(1); }
const FAM = read('tools/art/families.json'), monFam = FAM.families || {}, npcFam = (FAM.npcs || {}).families || {};
const monOwner = {}; for (const [f, v] of Object.entries(monFam)) for (const i of Object.keys(v.ids || {})) monOwner[i] = f;
const bookIds = books.map(b => new Set(b.map(m => m.i)));   // [2014, 2024]
const srdN = NP.srd || [], roleN = NP.roles || [];
// the role checks as a function, so the test can show it catches a role left out (a check that can't fail checks nothing)
const missingRoles = rs => NPC_ROLES.filter(i => !rs.some(r => r.i === i));
ok('every SRD NPC stat block from #293 is listed (' + NPC_SRD.length + ')', NPC_SRD.every(i => srdN.some(r => r.i === i)), NPC_SRD.filter(i => !srdN.some(r => r.i === i)));
ok('every SRD NPC is a monster in a book and has its monster family', srdN.every(r => ids.has(r.i) && monOwner[r.i] && r.family === monOwner[r.i]), srdN.filter(r => !(ids.has(r.i) && r.family === monOwner[r.i])).map(r => r.i));
ok('every everyday role from #293 is listed (' + NPC_ROLES.length + ')', missingRoles(roleN).length === 0, missingRoles(roleN));
ok('role check catches a role left out', missingRoles(roleN.filter(r => r.i !== 'innkeeper')).join() === 'innkeeper');
ok('no role twice, and no role id that is a monster id or monster family', new Set(roleN.map(r => r.i)).size === roleN.length && roleN.every(r => !ids.has(r.i) && !monFam[r.i]), roleN.filter(r => ids.has(r.i) || monFam[r.i]).map(r => r.i));
ok('every role borrows a stat block that is in each book', roleN.every(r => r.stats && bookIds[1].has(r.stats['2024']) && bookIds[0].has(r.stats['2014'])), roleN.filter(r => !(r.stats && bookIds[1].has(r.stats['2024']) && bookIds[0].has(r.stats['2014']))).map(r => r.i));
ok('every role has its own family in families.json (npcs, part 5)', roleN.every(r => r.family === r.i && npcFam[r.i] && npcFam[r.i].part === 5 && Object.keys(npcFam[r.i].ids || {}).join() === r.i && npcFam[r.i].acc === r.acc && /^#[0-9A-F]{6}$/i.test(r.acc)), roleN.filter(r => !(npcFam[r.i] && npcFam[r.i].part === 5)).map(r => r.i));
ok('no NPC family without a role', Object.keys(npcFam).every(f => roleN.some(r => r.i === f)), Object.keys(npcFam).filter(f => !roleN.some(r => r.i === f)));
ok('every role comes in young, adult or old only', roleN.every(r => Array.isArray(r.ages) && r.ages.length && r.ages.every(a => ['young', 'adult', 'old'].includes(a))));
ok('species marks are the 10 2024 SRD species, each with a mark and words', JSON.stringify(Object.keys(NP.species || {}).sort()) === JSON.stringify(SPECIES_2024) && Object.values(NP.species).every(s => s.n && s.mark && s.noun && typeof s.with === 'string'));
ok('ages young, adult, old and at least 6 accent colours', JSON.stringify(Object.keys(NP.ages || {})) === '["young","adult","old"]' && Object.values(NP.accents || {}).length >= 6 && Object.values(NP.accents).every(c => /^#[0-9A-F]{6}$/i.test(c)));
ok('NPC style is the base style worded for a person', NP.style === P.style.replace(/creature/g, 'character') && NP.negative === P.negative);
const npcAll = srdN.concat(roleN);
const npcBadP = npcAll.filter(r => !r.prompt || r.prompt.length > 700 || !r.prompt.startsWith(r.n + ',') || !r.prompt.endsWith(NP.style) || !/\{who\}.*\{with\}/.test(r.tpl || '') || !r.desc || r.desc.length > 300);
ok('every NPC has a prompt (starts with its name, ends with the style, at most 700 chars) and a {who}…{with} template', npcBadP.length === 0, npcBadP.map(r => r.i));
const npcHits = [...npcAll.map(r => [r.i, r.prompt + ' ' + r.tpl]), ...Object.entries(NP.species || {}).map(([k, s]) => [k, s.noun + s.with + ' ' + s.mark])].filter(([, s]) => RE.test(s || ''));
ok('no banned word in any NPC prompt or species text', npcHits.length === 0, npcHits.map(([k, s]) => k + ': ' + (s.match(RE) || [])[2]));
const npcArt = npcAll.filter(r => /\ba [aeiou]/i.test(r.desc));
ok('NPC articles right', npcArt.length === 0, npcArt.map(r => r.desc));

console.log(bad ? '\nFAILED' : '\nall art-prompts checks passed (' + rows.length + ' monster prompts, ' + npcAll.length + ' NPC prompts)');
process.exit(bad);
