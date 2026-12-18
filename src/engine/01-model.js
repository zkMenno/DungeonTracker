/* ============================================================================
   §1  MODEL — D&D Beyond JSON → compact() → DATA → derive() → D. Rules constants first, then the two transforms.
   Defines: ABIL, ABIL_NAME, ABIL_SLUG, SKILLS, MASTERY_WORDS, MA_DIE, CAMPAIGN_FEATS, slug(), richText(), cutText(), itemText(), ITEM_DESC, flatText(), DATA_FIT / fitData() (the size cap),
   DDB_DMG (damage type ids), crOfId / crText (challenge ratings), DDB_WILD_GROUP (Wild Shape forms), SURGE_FEATURES,
   SURGE_DIE, SURGE_MAX, surgeRows(), surgeTablesOf(), surgeClean(), surgeNoTable(), surgeRowFor(), clean(),
   GROW_KEEP, growNext() (the next levels' features, for the Grow tab §11b), ddbShape() and noMarkup() (odd answers in, no markup out), numOr / inRange / abId, itemBack() (an item's charges back at dawn), partyGear() (a party member's items, the Party view), compact() (used by Sync, §21; each class gets its rules edition, ed), activeModules() and derive() (re-run whenever the inventory changes).
   Relies on: PACK (the pack script), CLASS_MODULES (src/classes.js, optional), DATA_V (§2, read when compact() runs), GIFTS_U
   (server/pb_hooks/gifts_utils.js, put in by tools/build.js; read when partyGear() runs).
   Both transforms are pure: no DOM, no S. This file runs before DATA and D exist (§2 builds them).
   ============================================================================ */
// ── Rules constants ────────────────────────────────────────────────────────────────────────────────────────
const ABIL = ['str','dex','con','int','wis','cha'];
const ABIL_NAME = {str:'Strength',dex:'Dexterity',con:'Constitution',int:'Intelligence',wis:'Wisdom',cha:'Charisma'};
const ABIL_SLUG = {str:'strength',dex:'dexterity',con:'constitution',int:'intelligence',wis:'wisdom',cha:'charisma'};
const SKILLS = [
  ['Acrobatics','dex'],['Animal Handling','wis'],['Arcana','int'],['Athletics','str'],['Deception','cha'],
  ['History','int'],['Insight','wis'],['Intimidation','cha'],['Investigation','int'],['Medicine','wis'],
  ['Nature','int'],['Perception','wis'],['Performance','cha'],['Persuasion','cha'],['Religion','int'],
  ['Sleight of Hand','dex'],['Stealth','dex'],['Survival','wis']
];
const MASTERY_WORDS = ['Vex','Sap','Nick','Slow','Topple','Push','Cleave','Graze'];
// Campaign-only "feats" (DM handouts stored as feats in D&D Beyond) and custom tool ids come from the pack.
const CAMPAIGN_FEATS = PACK.campaignFeats || [];
const TOOL_IDS = PACK.toolNames || {};   // D&D Beyond stores custom tool proficiencies by item id only
// XP needed for each level: XP_TABLE[level - 1]; XP_TABLE[totalLevel] is the next level's threshold
// Monk Martial Arts die sides by Monk level and rules edition: 2024 d6 → d12, 2014 d4 → d10 (same level steps)
const MA_DIE = (lv, ed) => (lv >= 17 ? 12 : lv >= 11 ? 10 : lv >= 5 ? 8 : 6) - (ed === 2014 ? 2 : 0);
const XP_TABLE = [0,300,900,2700,6500,14000,23000,34000,48000,64000,85000,100000,120000,140000,165000,195000,225000,265000,305000,355000];
// ── Units ──────────────────────────────────────────────────────────────────────────────────────────
// The one place feet and pounds become metres and kilograms, as the rules books do it: 1.5 m per 5 ft, 0.45 kg per lb
// (D&D Beyond's numbers are imperial; the sheet is built metric, §3b turns it back on request). One decimal.
// (+1e-9: a half that floating point lands just under still rounds up; whole feet always give an exact tenth.)
// Used by derive() (and the class modules through x.ftToM), compactCreature, gear, spells; §3b's mToFt/kgToLb invert them.
const M_PER_5FT = 1.5, KG_PER_LB = 0.45;
const ftToM = ft => Math.round(ft / 5 * M_PER_5FT * 10 + 1e-9) / 10;   // 30 ft → 9, 5 ft → 1.5
const lbToKg = lb => Math.round(lb * KG_PER_LB * 10) / 10;              // 230 lb → 103.5

// ── Text helpers ───────────────────────────────────────────────────────────────────────────────────────────
// kebab-case id from a name ("Sleight of Hand" → "sleight-of-hand"), the form D&D Beyond uses in modifier subtypes
const slug = s => String(s||'').toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
// D&D Beyond HTML → plain text that keeps its shape: paragraph breaks (\n), list items ("• "), table cells (" ¦ ").
// With max, the text is cut at the last sentence end before max characters (if that keeps at least half) and gets " …".
// (the curly quotes too: D&D Beyond writes “Metamagic Options” as &ldquo;…&rdquo;, which showed as code on the
// Traits tab, AppTester-03 check of 8 Nov)
const richText = (s, max) => { let t = String(s||'').replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, ' ¦ ').replace(/<caption[^>]*>/gi, '\n').replace(/<\/caption>/gi, '\n').replace(/<li[^>]*>/gi, '\n• ').replace(/<\/(p|li|h\d|div|tr)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g,' ')
    .replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&mdash;/g,'—').replace(/&ndash;/g,'–').replace(/&rsquo;/g,'’').replace(/&lsquo;/g,'‘').replace(/&ldquo;/g,'“').replace(/&rdquo;/g,'”').replace(/&hellip;/g,'…')
    .replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{2,}/g,'\n').trim();
  return cutText(t, max); };
// Plain text cut to at most max characters: at the last sentence end before max (if that keeps at least half), plus " …".
// (Also for text that is plain already, like an item description cut shorter to fit, fitData: richText would read a
// "<" in it as the start of a tag.)
function cutText(t, max){ t = String(t || ''); if (max && t.length > max) { const cut = t.slice(0, max), end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n')); t = (end > max * .5 ? cut.slice(0, end + 1) : cut) + ' …'; } return t; }
// An item's description from D&D Beyond (HTML, homebrew included) → plain text for its tooltip on the Gear tab (§11
// itemTip), cut like feature texts (richText, max characters, " …"). Given itemMarks(html), it keeps D&D Beyond's bold (a <strong> or <b> on
// one line → **x**) and headings (<h1>–<h6> → a "## x" line), which the tooltip shows as bold and as section titles
// (fmtTip, §16; Menno, 18 Nov, H4-13: "the bold and other layout didn't come over to the item"). Also turns the quote and dash entities richText
// leaves alone into characters, and never leaves a "<" that could read as a tag: the server refuses stored sheets with
// markup in them (ddb_utils.js assertNoMarkup), and this is shown as escaped text anyway.
// An item description's bold and headings as itemText keeps them (items only, H4-13: a custom action's text is shown
// unformatted, so it goes through itemText alone)
const itemMarks = s => String(s||'')
    .replace(/<h[1-6][^>]*>([\s\S]{0,200}?)<\/h[1-6]>/gi, (m, x) => { x = x.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); return x ? '</p><p>## ' + x.replace(/^#+\s*/, '') + '</p>' : ' '; })
    .replace(/<(strong|b)\b[^>]*>([^<\n]{1,200}?)<\/\1>/gi, (m, t, x) => { x = x.trim(); return x && !x.includes('*') ? '**' + x + '**' : ' ' + x + ' '; });
const ITEM_ENT = {quot:'"', apos:"'", lsquo:'‘', rsquo:'’', ldquo:'“', rdquo:'”', hellip:'…', times:'×', minus:'−', frac12:'½', frac14:'¼', deg:'°'};
const itemText = (s, max) => richText(String(s||'')
    .replace(/&(#\d{2,5}|[a-z]\w{1,7});/gi, (m, e) => {
    if (e[0] === '#') { const c = +e.slice(1); return c === 60 || c === 62 || c < 32 ? ' ' : String.fromCharCode(c); }
    return ITEM_ENT[e.toLowerCase()] || (/^(nbsp|amp|mdash|ndash|lt|gt)$/i.test(e) ? m : ' '); }), max)
  .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/<(?=\s*[a-zA-Z!/?])/g, '‹');
// ── Wild Magic tables from the player's own sheet ──────────────────────────────────────────────────────────
// The Wild Magic Surge (Sorcerer, d100) and Wild Surge (Path of Wild Magic Barbarian, d8) tables are the publisher's
// text: not in the SRD, so the app never ships them (no table text in the repo, fixtures included). A player's own
// D&D Beyond sheet may carry the table inside that feature's description, though. Then, on the owner's own device
// only, the surge card shows that player's row (§8c): the rows are read from D&D Beyond's answer when the owner syncs
// (surgeKeep, §2) and kept in this device's storage, never in DATA. DATA is what a party or public sheet and a
// copy are served, so the publisher's table would reach other people that way (review of 3 Nov).
// The features whose description may hold the table, per kind: the feature itself, or a table listed as a feature of
// its own (not seen in real data yet, so both are read).
const SURGE_FEATURES = { sorc: /^Wild Magic Surge( Table)?$/i, barb: /^(Wild Surge|Wild Magic Table)$/i };
// the highest number on each kind's die
const SURGE_DIE = { sorc: 100, barb: 8 };
// Limits for reading a description: a longer one (homebrew, or not the table at all) is skipped; at most this many
// rows, each effect cut to so many characters (D&D Beyond's own effects are a sentence or three).
const SURGE_MAX = { html: 50000, rows: 100, cell: 600, t: 500 };
// A feature description (D&D Beyond's HTML) → its table rows [{lo, hi, t}] (lo…hi the numbers on the die, t the
// effect as plain text), sorted; null when fewer than two rows are found. Rows come from the table's own rows (<tr>):
// the first cell a number or a range ("01–02", "1"), the other cells the effect, every paragraph of it (a cell over
// several lines stays one row; text after the table is never part of one). Without a table, lines that start with a
// two-digit range ("01–02 effect") are read. On a d100 table "00" means 100. max: the die's highest number.
function surgeRows(html, max){
  const src = String(html || ''), top = max || 100, rows = [];
  if (!src || src.length > SURGE_MAX.html) return null;
  const num = (s, wide) => { const v = +s; return v === 0 && wide ? 100 : v; };
  // one row from its number cell and its effect text
  const add = (n, effect) => {
    const m = String(n).trim().match(/^(\d{1,3})(?:\s*[–—-]\s*(\d{1,3}))?$/); if (!m || rows.length >= SURGE_MAX.rows) return;
    const wide = m[1].length > 1 || (m[2] || '').length > 1, lo = num(m[1], wide), hi = m[2] != null ? num(m[2], wide) : lo;
    let t = String(effect || '').replace(/\s+/g, ' ').trim();
    if (!(lo >= 1 && hi >= lo && hi <= top) || !t) return;
    if (t.length > SURGE_MAX.t) t = t.slice(0, SURGE_MAX.t - 3).replace(/\s\S*$/, '') + '…';
    rows.push({ lo, hi, t });
  };
  const trs = src.match(/<tr[\s>][\s\S]*?<\/tr>/gi);
  if (trs) trs.forEach(tr => {
    const cells = tr.split(/<\/t[dh]>/i).map(c => richText(c.slice(0, SURGE_MAX.cell * 4)).replace(/\n/g, ' ')).filter(c => c.trim());
    if (cells.length >= 2) add(cells[0], cells.slice(1).join(', '));
  });
  else richText(src).split('\n').forEach(line => {
    const m = line.slice(0, SURGE_MAX.cell).match(/^\s*(\d{2}\s*[–—-]\s*\d{2})\s+(\S.{2,})$/);
    if (m) add(m[1], m[2]);
  });
  rows.sort((a, b) => a.lo - b.lo);
  return rows.length >= 2 ? rows : null;
}
// D&D Beyond's character JSON (with or without its {data:…} wrapper) → { sorc, barb }: each {rows, page} from the
// first matching class feature with a table (page: the feature's page in its book, if D&D Beyond gives one), or null.
function surgeTablesOf(full){
  const d = (full && (full.data || full)) || {}, out = { sorc: null, barb: null };
  (d.classes || []).forEach(c => (c && c.classFeatures || []).forEach(f => {
    const x = f && f.definition; if (!x || !(x.requiredLevel <= (c.level || 0))) return;
    Object.keys(SURGE_FEATURES).forEach(k => {
      if (out[k] || !SURGE_FEATURES[k].test(x.name || '')) return;
      const rows = surgeRows(x.description || x.snippet, SURGE_DIE[k]);
      if (rows) out[k] = { rows, page: Number.isInteger(+x.sourcePageNumber) && +x.sourcePageNumber > 0 ? +x.sourcePageNumber : null };
    });
  }));
  return out;
}
// Stored tables come from this device's storage, so they're checked again before use: rows with whole numbers on the
// die (1…max, lo ≤ hi) and a text, at most SURGE_MAX.rows, texts cut; a page only as a whole number. → {rows, page}
// with rows null when none are left.
function surgeClean(x, max){
  const rows = (x && Array.isArray(x.rows) ? x.rows : []).filter(r => r && Number.isInteger(r.lo) && Number.isInteger(r.hi) && r.lo >= 1 && r.hi >= r.lo && r.hi <= max && typeof r.t === 'string' && r.t.trim())
    .slice(0, SURGE_MAX.rows).map(r => ({ lo: r.lo, hi: r.hi, t: r.t.slice(0, SURGE_MAX.t) }));
  return { rows: rows.length ? rows : null, page: x && Number.isInteger(x.page) && x.page > 0 ? x.page : null };
}
// A class feature's description for DATA: as it is, except a Wild Magic surge feature's, whose table (and, without a
// table, its two-digit-range lines) is left out
function surgeNoTable(f){
  const t = f.description || f.snippet || '';
  if (!Object.values(SURGE_FEATURES).some(re => re.test(f.name || ''))) return t;
  return String(t).replace(/<table[\s>][\s\S]*?<\/table>/gi, ' ').replace(/<(p|li|div)[^>]*>\s*\d{2}\s*[–—-]\s*\d{2}\s[\s\S]*?<\/\1>/gi, ' ');
}
// the row for a number on the die (n), or null
const surgeRowFor = (rows, n) => (rows || []).find(x => n >= x.lo && n <= x.hi) || null;
// D&D Beyond HTML → one line of plain text (all whitespace collapsed)
const clean = s => String(s||'').replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&mdash;/g,'—').replace(/&ndash;/g,'–').replace(/\s+/g,' ').trim();

// ── Companions: D&D Beyond's "Extras" (data.creatures) → DATA.creatures (§12c) ─────────────────────────────────
// D&D Beyond's skill and movement ids (its own numbering; 🟡 checked against its rules data, not its docs)
const DDB_SKILL = { 1: 'Athletics', 2: 'Acrobatics', 3: 'Sleight of Hand', 4: 'Stealth', 5: 'Arcana', 6: 'History', 7: 'Investigation', 8: 'Nature', 9: 'Religion',
  10: 'Animal Handling', 11: 'Insight', 12: 'Medicine', 13: 'Perception', 14: 'Survival', 15: 'Deception', 16: 'Intimidation', 17: 'Performance', 18: 'Persuasion' };
const DDB_MOVE = { 1: '', 2: 'burrow', 3: 'climb', 4: 'fly', 5: 'swim' }, DDB_SENSE = { 1: 'Blindsight', 2: 'Darkvision', 3: 'Tremorsense', 4: 'Truesight' };
// D&D Beyond's damage type ids (actions and custom actions name the type by number; items and spells by name).
// 🟡 7 = Fire checked against a real sheet (a Dragonborn's "Breath Weapon (Fire)"); the rest is D&D Beyond's own
// order of its damage types, as its rules data lists them.
const DDB_DMG = { 1: 'Bludgeoning', 2: 'Piercing', 3: 'Slashing', 4: 'Necrotic', 5: 'Acid', 6: 'Cold', 7: 'Fire', 8: 'Lightning', 9: 'Thunder', 10: 'Poison', 11: 'Psychic', 12: 'Radiant', 13: 'Force' };
// D&D Beyond's challenge rating ids → the rating: 1 = 0, 2 = 1/8, 3 = 1/4, 4 = 1/2, then id − 4 (🟡 checked against
// a real sheet: Mastiff 2 = 1/8, Wolf 3 = 1/4, Adult Blue Dragon 20 = 16; AppTester-04, 8 Nov). null when unknown.
const crOfId = id => { id = +id; return !(id >= 1 && id <= 40) ? null : id === 1 ? 0 : id === 2 ? 0.125 : id === 3 ? 0.25 : id === 4 ? 0.5 : id - 4; };
// a challenge rating as the books write it: 1/8, 1/4, 1/2, 1, 2…
const crText = cr => cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr);
// D&D Beyond's Extras group of Wild Shape forms (🟡 seen once: the Wolf a Druid added under Wild Shape, groupId 1, next
// to pets in group 2; AppTester-04, 8 Nov). Those show as forms with the Druid's limits (§12c), the rest as companions.
const DDB_WILD_GROUP = 1;
// one creature: what the card shows and rolls; texts as plain text (richText), never D&D Beyond's HTML
function compactCreature(x, i){
  const d = x.definition || {}, nick = x.name && x.name !== d.name ? x.name : '';
  const ft = v => ftToM(+v || 0) + ' m';
  const moves = (d.movements || []).filter(m => +m.speed > 0).map(m => m.movementId);
  return { id: String(x.id || '').replace(/\D/g, '') || String(i + 1), name: nick || d.name || '?', kind: nick ? d.name : '', avatar: d.avatarUrl || d.largeAvatarUrl || null,
    // (its challenge rating, flying and swimming speeds and D&D Beyond's group: what a Wild Shape form is checked against)
    cr: crOfId(d.challengeRatingId), fly: moves.includes(4) || undefined, swim: moves.includes(5) || undefined, ws: +x.groupId === DDB_WILD_GROUP || undefined,
    ac: +d.armorClass || 10, hpMax: +d.averageHitPoints || 1, hpDice: (d.hitPointDice || {}).diceString || '', removed: +x.removedHitPoints || 0, temp: +x.temporaryHitPoints || 0,
    speed: (d.movements || []).map(m => (DDB_MOVE[m.movementId] ? DDB_MOVE[m.movementId] + ' ' : '') + ft(m.speed)).join(', '),
    stats: [1, 2, 3, 4, 5, 6].map(i => ((d.stats || []).find(s => s.statId === i) || {}).value || 10),
    saves: (d.savingThrows || []).map(s => ({ a: (+s.statId || 1) - 1, v: (+s.bonusModifier || 0) })).filter(s => s.a >= 0 && s.a < 6),
    skills: (d.skills || []).filter(s => DDB_SKILL[s.skillId]).map(s => ({ name: DDB_SKILL[s.skillId], v: (+s.value || 0) + (+s.additionalBonus || 0) })),
    senses: (d.senses || []).filter(s => DDB_SENSE[s.senseId]).map(s => DDB_SENSE[s.senseId] + ' ' + String(s.notes || '').replace(/(\d+) ft\.?/, (m, n) => ft(n))).concat(d.passivePerception ? ['passive Perception ' + d.passivePerception] : []).join(', '),
    traits: richText(d.specialTraitsDescription, 3000), actions: richText(d.actionsDescription, 3000), bonus: richText(d.bonusActionsDescription, 1500), reactions: richText(d.reactionsDescription, 1500) };
}

// ── Future features for the Grow tab (§11b) ────────────────────────────────────────────────────────────────
// D&D Beyond's character JSON lists every feature of a class and its subclass for all 20 levels (classes[].classFeatures,
// each with definition.requiredLevel; also classes[].definition.classFeatures and subclassDefinition.classFeatures as
// bare definitions: all three are read, the first one met wins). The Grow tab looks at most GROW_KEEP.ahead levels
// ahead and never past character level 20, so only those levels are kept: name, level, s (1 for a subclass feature)
// and a plain-text snippet (richText: no HTML) of at most GROW_KEEP.t characters; at most GROW_KEEP.n per class.
// A Sorcerer 1 / Fighter 1 / Rogue 1 keeps about 15 entries per class (≈ 4 KB each); a level 20 character none.
const GROW_KEEP = { ahead: 5, n: 16, t: 240 };
// one class of D&D Beyond's JSON and the character's total level → [{n, l, s?, t}], by level
function growNext(c, total){
  if (!c) return [];
  const lv = +c.level || 0, top = Math.min(20, lv + Math.min(GROW_KEEP.ahead, Math.max(0, 20 - (+total || 0)))), seen = new Set(), out = [];
  const add = (f, sub) => {
    if (!f || typeof f.name !== 'string' || f.hideInSheet) return;
    const l = +f.requiredLevel; if (!(l > lv && l <= top) || /^Core .* Traits$/.test(f.name)) return;
    const key = l + '|' + f.name; if (seen.has(key)) return; seen.add(key);
    // snippet first (D&D Beyond's short version), a Wild Magic table never (surgeNoTable); a stray "<" can't start a tag
    const t = richText(surgeNoTable({ name: f.name, description: f.snippet || f.description }), GROW_KEEP.t).replace(/\n+/g, ' ').replace(/<(?=\s*[a-zA-Z!/?])/g, '‹');
    out.push({ n: f.name.slice(0, 80).replace(/</g, '‹'), l, s: sub ? 1 : undefined, t });
  };
  (c.classFeatures||[]).forEach(x => x && x.definition && add(x.definition, x.definition.isSubClassFeature));
  ((c.definition||{}).classFeatures||[]).forEach(f => add(f, false));
  ((c.subclassDefinition||{}).classFeatures||[]).forEach(f => add(f, true));
  return out.sort((a, b) => a.l - b.l).slice(0, GROW_KEEP.n);
}

// ── compact(): D&D Beyond JSON → DATA ──────────────────────────────────────────────────────────────────────
// Item descriptions in DATA: at most max characters each, short ones once total is spent. max was 1,400 until 25 Nov
// (Menno: Harkon's Bite ended in "The rest of the text is on D&D Beyond": "Just give me the whole description"); now
// high enough for any real item, and fitData below still trims the longest first on a freak sheet near the server's limit.
const ITEM_DESC = { max: 20000, short: 300, total: 200000 };
// one line of text, spaces squeezed (to compare an item's short text with the start of its description)
const flatText = s => String(s || '').replace(/\s+/g, ' ').trim();
// ── Size: the server stores characters.data up to 524,288 bytes (migration 1763400000); a bigger one is refused ──
// compact() keeps the whole sheet under DATA_FIT bytes (UTF-8, as the server counts): when it's bigger, fitData() cuts
// item descriptions in a fixed order that doesn't depend on the inventory's order (longest first, then by D&D
// Beyond id): first each one to ITEM_DESC.short, then empty; then the Grow tab's next-level texts (k.next[].t); then the
// items' short texts to 80 characters. What's cut only shortens tooltips. (Spell and feature texts are never cut.) A sheet still too big is refused by the server: the web app says so plainly
// (web/sheet-boot.js saveData, "This character is too big…"). Independent review M1, 4 Nov.
const DATA_FIT = 460000;   // well above any normal sheet (30–150 KB): only a freak one is cut
const utf8Len = s => new TextEncoder().encode(s).length;
function fitData(out){
  let size = utf8Len(JSON.stringify(out));
  if (size <= DATA_FIT) return out;
  // set one text field, keeping the running size (a JSON string's bytes: its escaped form)
  const set = (o, k, v) => { size += utf8Len(JSON.stringify(v)) - utf8Len(JSON.stringify(o[k])); o[k] = v; };
  const order = (out.inventory || []).filter(i => i.desc).sort((a, b) => b.desc.length - a.desc.length || String(a.id).localeCompare(String(b.id)));
  for (const i of order) { if (size <= DATA_FIT) return out; if (i.desc.length > ITEM_DESC.short + 2) set(i, 'desc', cutText(i.desc, ITEM_DESC.short)); }
  // emptied: the short text comes back where it was left out for being the description's start
  for (const i of order) { if (size <= DATA_FIT) return out; if (!i.text) set(i, 'text', flatText(i.desc).slice(0, 260)); set(i, 'desc', ''); }
  for (const k of out.classes || []) for (const f of k.next || []) { if (size <= DATA_FIT) return out; if (f.t) set(f, 't', ''); }
  // last, the items' short texts (a charges counter's line, §2) down to their first 80 characters
  for (const i of order.concat((out.inventory || []).filter(i => !order.includes(i)))) { if (size <= DATA_FIT) return out; if ((i.text || '').length > 80) set(i, 'text', i.text.slice(0, 79) + '…'); }
  // still too big (review L1, 8 Nov: a sheet with huge custom actions or feature texts): custom actions' texts to 200,
  // picked options' snippets to 120, then the feature and feat texts to 300 and, last, empty. So any sheet fits.
  for (const a of out.customActions || []) { if (size <= DATA_FIT) return out; if ((a.text || '').length > 202) set(a, 'text', cutText(a.text, 200)); }
  const feats = (out.classes || []).flatMap(k => k.features || []).concat(out.feats || []);
  for (const f of feats) for (const o of f.opts || []) { if (size <= DATA_FIT) return out; if ((o.t || '').length > 122) set(o, 't', cutText(o.t, 120)); }
  for (const f of feats) { if (size <= DATA_FIT) return out; if ((f.text || '').length > 302) set(f, 'text', cutText(f.text, 300)); }
  for (const f of feats) { if (size <= DATA_FIT) return out; if (f.text) set(f, 'text', ''); }
  for (const a of out.customActions || []) { if (size <= DATA_FIT) return out; if (a.text) set(a, 'text', ''); }
  return out;
}
// ── Odd answers (fuzz test of 8 Nov, tools/test/fuzz-sheet.js) ──
// D&D Beyond's answer is read as it comes, so a list that came as something else (null is fine, a string or an object
// isn't) or a null inside one made compact() throw: a failed sync, or a blank sheet on a first open in the web app.
// ddbShape() fixes the shape in place before compact() reads it: these keys, wherever they are, become a list ([] if
// they weren't one), a null entry in such a list an empty object; DDB_GROUPS (lists by source: race, class, feat…) become
// objects of lists. Changes the answer it is given (callers pass a fresh parse) and returns it.
const DDB_LISTS = new Set(['classes', 'classFeatures', 'inventory', 'properties', 'grantedModifiers', 'bonusTypes', 'creatures', 'stats', 'bonusStats',
  'overrideStats', 'senses', 'savingThrows', 'skills', 'movements', 'spells', 'classSpells', 'feats', 'conditions', 'characterValues', 'spellSlots',
  'pactMagic', 'racialTraits', 'sources', 'higherLevelDefinitions', 'categories']);
const DDB_GROUPS = ['modifiers', 'actions', 'spells', 'options', 'choices'];   // categories, choices: #126
function ddbShape(d){
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v), seen = new Set();
  const walk = (o, depth) => { if (!o || typeof o !== 'object' || seen.has(o) || depth > 12) return; seen.add(o);
    Object.keys(o).forEach(k => { let v = o[k];
      if (!Array.isArray(o) && DDB_LISTS.has(k) && v != null && !(k === 'spells' && o === d)) { if (!Array.isArray(v)) v = o[k] = []; for (let i = 0; i < v.length; i++) if (v[i] == null) v[i] = {}; }
      walk(v, depth + 1); }); };
  if (!isObj(d)) return {};
  DDB_GROUPS.forEach(g => { if (d[g] == null) return; if (!isObj(d[g])) d[g] = {};
    Object.keys(d[g]).forEach(k => { const l = d[g][k]; d[g][k] = Array.isArray(l) ? l.map(x => x == null ? {} : x) : []; }); });
  walk(d, 0);
  return d;
}
// The stored sheet may hold no markup (the server's assertNoMarkup refuses it, ddb_utils.js): names, labels and other
// strings compact() keeps as they are (an item, spell or feature name, a homebrew label) lose a tag-like "<" here,
// keys too: "<b>Axe" → "‹b>Axe". A plain "<" ("HP < 10", "<3") stays. Applied to compact()'s output.
const noMarkup = v => typeof v === 'string' ? v.replace(/<(?=\s*[a-zA-Z!/?])/g, '‹')
  : Array.isArray(v) ? v.map(noMarkup)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [noMarkup(k), noMarkup(x)])) : v;
// a number from D&D Beyond as it is, or (a text where a number belongs) that text as a number, else 0; null stays null
// (inRange: the same, within 0…a million: no negative or absurd quantity or weight; abId: an ability id 1–6, or null)
const numOr = v => v == null || typeof v === 'number' ? v : Number.isFinite(+v) ? +v : 0;
const inRange = v => (v = numOr(v)) == null ? v : Math.min(1e6, Math.max(0, v));
const abId = v => (v >= 1 && v <= 6 ? Math.floor(+v) : null);
// How many charges an item gets back at dawn, from D&D Beyond's limitedUse: its resetTypeDescription ("Regains 1d6 + 4
// expended charges daily at dawn"), else the item's own description. → '1d6+4', '1d3', '2' (a fixed number), or
// undefined: all of them come back (the text says "all", or names no number), as before. The engine treats dawn as
// the long rest, like D&D Beyond (§18e finishLongRest rolls the dice). AppTester-04 check, 8 Nov: the Staff of Healing
// came back in full.
function itemBack(lu, desc){
  const one = t => { const m = String(t || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
      .match(/\bregains?\s+(all|\d{1,2}d\d{1,2}(?:\s*[+\-−]\s*\d{1,2})?|\d{1,2})\b[^.]{0,40}?\b(?:charges?|uses?)\b/i);
    return m && (/^all$/i.test(m[1]) ? 'all' : m[1].replace(/\s+/g, '').replace('−', '-')); };
  const b = one(lu && lu.resetTypeDescription) || one(desc);
  return b && b !== 'all' && !/^0$/.test(b) ? b : undefined;
}
// A party member's items as their own sheet counts them, for the Gear tab's Party view (#801 D1b, §11 partyPanel):
// inv: D&D Beyond's (their characters.data.inventory), less what their tracker marks dropped (state.gear "<id>:lost",
// only while "<id>:q" still matches, as §2 keepGear and the server's itemOn) and less what they gave away (out: their
// gift rows, counted by GIFTS_U.giftsLeft as the server and §2 giftLeft do); then their items added in the app
// (state.addm's live entries), which hold the gifts they accepted. So a given item shows once, on the receiver's side
// (D16a). An entry with all of it dropped or given is out; one D&D Beyond itself lists at 0 stays. → [{id, name, qty,
// filter, type, added, from}]
function partyGear(inv, state, out){
  const st = state && typeof state === 'object' ? state : {}, g = st.gear && typeof st.gear === 'object' ? st.gear : {};
  const rows = Array.isArray(out) ? out : [], m = st.addm && typeof st.addm === 'object' && !Array.isArray(st.addm) ? st.addm : {};
  const left = (id, q) => { const r = rows.filter(x => x && x.src === id); return r.length ? GIFTS_U.giftsLeft(r, q).left : q; };
  const item = (i, id, q, gone) => ({ id, name: String(i.name || ''), qty: q, filter: String(i.filter || ''), type: String(i.type || ''), added: !!i.added || /^add-/.test(id), from: typeof i.from === 'string' ? i.from : '', gone });
  const ddb = (Array.isArray(inv) ? inv : []).filter(i => i && typeof i.name === 'string' && i.name.trim()).map(i => {
    const id = String(i.id), q = Math.max(0, Math.floor(+i.qty || 0)), lost = +g[id + ':q'] === q ? Math.min(q, Math.max(0, Math.floor(+g[id + ':lost'] || 0))) : 0;
    return item(i, id, left(id, q) - lost, lost > 0 || rows.some(x => x && x.src === id)); });
  const added = Object.keys(m).map(id => [id, m[id]]).filter(([id, v]) => /^add-/.test(id) && v && !('gone' in v) && v.inv && typeof v.inv.name === 'string' && v.inv.name.trim())
    .sort((a, b) => (+a[1].at || 0) - (+b[1].at || 0)).map(([id, v]) => { const q = Math.max(1, Math.floor(+v.inv.qty) || 1), sp = Math.min(999, Math.max(0, Math.floor(+v.spent) || 0)); return item(v.inv, id, left(id, q + sp) - sp, rows.some(x => x && x.src === id)); });
  return ddb.concat(added).filter(i => !(i.gone && i.qty <= 0)).map(i => { delete i.gone; return i; });
}
// D&D Beyond character JSON (with or without its {data:…} wrapper) → the small DATA object stored in the page:
// only what the sheet uses, long texts trimmed. Stamps DATA_V and syncedAt (a new syncedAt resets the play state).
function compact(full){
  const d = ddbShape((full && full.data) || full);
  const coreIds = {};
  // The options picked for a feature or feat (D&D Beyond's options, componentId = the feature's or feat's id): Divine
  // Order → Thaumaturge, Metamagic → Quickened Spell, Magic Initiate → Charisma. [{n, t}]: name and a plain-text
  // snippet, at most 8 per feature, shown under it on the Traits tab (AppTester-03 check, 8 Nov: the sheet said
  // "choose one" without saying which).
  const optsOf = (list, id) => { const o = (list||[]).filter(x => x && x.definition && x.componentId === id && x.definition.name).slice(0, 8)
    .map(x => ({ n: String(x.definition.name).slice(0, 80).replace(/</g, '‹'), t: clean(x.definition.snippet || x.definition.description).slice(0, 300).replace(/</g, '‹') }));
    return o.length ? o : undefined; };
  // a class whose definition has no name can't be shown or looked up (#126: "Halfling undefined 3" in the header): left out
  const classes = (d.classes||[]).filter(c => c && c.definition && typeof c.definition.name === 'string' && c.definition.name).map(c => {
    const core = (c.classFeatures||[]).find(f => f && f.definition && /^Core .* Traits$/.test(f.definition.name));
    if (core) coreIds[c.definition.name] = core.definition.id;
    return {
      name: c.definition.name, level: Math.min(20, Math.max(0, Math.floor(+c.level) || 0)), starting: !!c.isStartingClass, cid: c.id,
      spellAbility: abId(c.definition.spellCastingAbilityId || (c.subclassDefinition && c.subclassDefinition.spellCastingAbilityId)),
      hitDie: c.definition.hitDice, used: Math.max(0, Math.floor(+c.hitDiceUsed) || 0),
      sub: c.subclassDefinition && typeof c.subclassDefinition.name === 'string' ? c.subclassDefinition.name : null,
      coreId: core ? core.definition.id : null,
      // rules edition: 2024 when the class comes from the 2024 Player's Handbook (D&D Beyond source 145) or has the
      // 2024-only "Epic Boon" feature (checked on the unfiltered list, since it's a level 19 feature); else 2014.
      // Rest rules differ between them (Channel Divinity, Wild Shape, Rage, hit dice), see src/classes.js.
      ed: ((c.definition.sources||[]).some(s => s.sourceId === 145) || (c.classFeatures||[]).some(f => f && f.definition && f.definition.name === 'Epic Boon')) ? 2024 : 2014,
      // (D&D Beyond's own hidden copies, hideInSheet, are left out, and a feature listed twice under one class, the
      // 2024 Bard's "Bardic Inspiration" at levels 1 and 5, shows once: D&D Beyond's sheet shows each once too)
      features: (seen => (c.classFeatures||[]).map(f => f && f.definition).filter(f => f && typeof f.name === 'string')
        .filter(f => f.requiredLevel <= c.level && !f.hideInSheet && !/^Core .* Traits$/.test(f.name) && !/Subclass$/.test(f.name))
        .filter(f => !seen.has(f.name) && seen.add(f.name))
        // (a Wild Magic surge feature's table is left out of its text: the publisher's table must not reach shared
        // sheets through DATA; the owner's own device keeps the rows instead, surgeKeep §2)
        .map(f => ({name:f.name, level:f.requiredLevel, text: richText(surgeNoTable(f), 1400), opts: optsOf((d.options||{}).class, f.id)})))(new Set())
    };
  });
  // ── Grow tab (§11b): each class's features of the next levels, from D&D Beyond's own list (k.next, growNext below) ──
  const growLv = classes.reduce((a, k) => a + (+k.level || 0), 0), growSrc = (d.classes||[]).filter(c => c && c.definition);
  classes.forEach((k, i) => { k.next = growNext(growSrc[i], growLv); });
  // class-feature id → class name (also for the spells and per-level hit points below)
  const featCls = {};
  (d.classes||[]).forEach(c => c && c.definition && (c.classFeatures||[]).forEach(f => { if (f && f.definition) featCls[f.definition.id] = c.definition.name; }));
  // the class options whose ability bonus to a skill is "minimum of +1" (2024 Cleric Thaumaturge, Druid Magician), by
  // option id = the modifier's componentId (min1 below; review L5: not every ability bonus has that floor)
  const min1Opts = new Set(((d.options||{}).class||[]).filter(o => o && o.definition && /^(Thaumaturge|Magician)$/i.test(o.definition.name || '')).map(o => o.definition.id));
  // Multiclassing: a class taken after the first grants only some of its starting proficiencies (2014 Druid: armour
  // and shields, not its saving throws or the Herbalism Kit; 2014 Barbarian: shields and weapons, not STR / CON saves).
  // D&D Beyond marks each modifier of a class feature with availableToMulticlass; the 2014 classes' "Proficiencies"
  // feature isn't the 2024 "Core … Traits" one derive() knows by name, so the flag is kept (nomc) and derive() leaves
  // those out (AppTester-04 check, 8 Nov: a Rogue / Druid / Barbarian showed five proficient saves instead of two).
  const startCls = ((d.classes||[]).find(c => c && c.isStartingClass && c.definition) || {definition:{}}).definition.name || null;
  // Who gives a modifier: its componentId is a class feature's, a picked option's (Cloud Rune, Eldritch Mind), a
  // species trait's (Brave), a feat's or an item's id. Named on the roll card's advantage line (edges, derive()).
  const compName = {}, nameIt = x => { if (x && x.id != null && typeof x.name === 'string' && x.name && compName[x.id] == null) compName[x.id] = x.name.slice(0, 60); };
  (d.classes||[]).forEach(c => c && (c.classFeatures||[]).forEach(f => f && nameIt(f.definition)));
  Object.values(d.options||{}).forEach(l => (l||[]).forEach(o => o && nameIt(o.definition)));
  ((d.race||{}).racialTraits||[]).forEach(t => t && nameIt(t.definition));
  (d.feats||[]).forEach(f => f && nameIt(f.definition));
  (d.inventory||[]).forEach(i => i && nameIt(i.definition));
  const mods = [];
  for (const [src, list] of Object.entries(d.modifiers||{})) for (const m of (list||[])) {
    // advantage / disadvantage (#189): D&D Beyond's restriction text ('' or null: always; else when it applies, "to
    // avoid or end the Frightened condition") as rs, always a string, so a sheet saved before this has none and its
    // modifiers are left out (they can't tell an always-on advantage from a conditional one); who: the feature's name
    const edge = m.type === 'advantage' || m.type === 'disadvantage';
    mods.push({src, type:m.type, sub:m.subType, value:m.value, fixed:m.fixedValue, dice: m.dice ? m.dice.diceString : null, comp:m.componentId, statId:m.statId, label:m.friendlySubtypeName, pbBonus: (m.bonusTypes||[]).includes(1) || undefined,
      nomc: src === 'class' && m.availableToMulticlass === false && startCls && featCls[m.componentId] && featCls[m.componentId] !== startCls || undefined,
      // hit points per level from a class feature count that class's levels (Draconic Resilience: +1 per Sorcerer
      // level), not the character's: D&D Beyond does the same. Feats and species (Tough) count every level.
      cls: src === 'class' && m.subType === 'hit-points-per-level' && featCls[m.componentId] || undefined,
      min1: m.statId && min1Opts.has(m.componentId) || undefined,
      rs: edge ? String(m.restriction || '').trim().slice(0, 160) : undefined, who: edge && compName[m.componentId] || undefined});
  }
  const actions = [];
  for (const [src, list] of Object.entries(d.actions||{})) for (const a of (list||[])) {
    if (typeof a.name !== 'string') continue;   // a nameless action (odd data) can't be shown or matched to a feature
    const lu = a.limitedUse;
    actions.push({src, name:a.name, max: lu ? lu.maxUses : null, used: lu ? lu.numberUsed : 0, reset: lu ? lu.resetType : null,
      act: a.activation ? a.activation.activationType : null,   // 1 action, 3 bonus action, 4 reaction, 2 no action, 8 special
      // D&D Beyond often stores uses as a formula (e.g. Bardic Inspiration = CHA mod) with maxUses 0
      statUses: lu && lu.statModifierUsesId || null, pbUses: !!(lu && lu.useProficiencyBonus), pbOp: lu ? lu.proficiencyBonusOperator : null,
      text: clean(a.snippet || a.description).slice(0,360),
      // an action that deals damage by itself (a Dragonborn's Breath Weapon): its dice as D&D Beyond has them at this
      // level, the damage type, and the save (ability id) with the ability its DC is worked out from (dcAb) or a fixed
      // DC. A roll button on the Combat tab (derive featActs, §10 featActsCard). Absent for every other action.
      roll: a.dice && a.dice.diceString && DDB_DMG[a.damageTypeId] ? { dice: String(a.dice.diceString).replace(/[^\dd+-]/gi, '').slice(0, 20), type: DDB_DMG[a.damageTypeId],
        save: +a.saveStatId || null, dcAb: +a.abilityModifierStatId || null, dc: +a.fixedSaveDc || null } : undefined});
  }
  // ── Custom actions (D&D Beyond → Actions → Manage custom actions): what a roll button on the Combat tab needs, as
  // plain numbers and text (no markup), at most 30, texts cut. kind: D&D Beyond's action type (1 weapon, 2 spell,
  // 3 general); atk: it has an attack roll (a to-hit stat, a to-hit bonus or an attack type); stat / prof / toHit for
  // that roll; dice, flat and type for the damage; save (ability id) and dc (fixed) for a saving throw. ──
  const num = v => (v === null || v === undefined || v === '' || !isFinite(+v)) ? null : +v;
  // (within limits, so an absurd homebrew number never turns Infinity in derive(); fuzz test of 8 Nov)
  const lim = (v, m) => (v == null ? null : Math.max(-m, Math.min(m, v)));
  const customActions = (Array.isArray(d.customActions) ? d.customActions : []).filter(a => a && a.name).slice(0, 30).map((a, i) => {
    const n = num(a.diceCount), s = num(a.diceType), stat = num(a.statId);
    return { id: String(a.id || i + 1).replace(/[^\w-]/g, '').slice(0, 20) || String(i + 1), name: String(a.name).slice(0, 80).replace(/</g, '‹'),
      text: itemText(a.description || a.snippet, 600), act: num((a.activation || {}).activationType) || num(a.activationType),
      // (a stat with a saving throw is the DC's ability, not an attack: D&D Beyond shows those as a DC)
      kind: num(a.actionType), atk: num(a.toHitBonus) != null || num(a.attackSubtype) != null || a.displayAsAttack === true || (stat != null && num(a.saveStatId) == null),
      stat: stat >= 1 && stat <= 6 ? stat : null, prof: !!a.isProficient, toHit: lim(num(a.toHitBonus), 1000),
      dice: n > 0 && s > 0 ? Math.min(n, 40) + 'd' + Math.min(s, 100) : null, flat: lim((num(a.fixedValue) || 0) + (num(a.damageBonus) || 0), 1000),
      type: DDB_DMG[a.damageTypeId] || null, save: num(a.saveStatId) >= 1 && num(a.saveStatId) <= 6 ? num(a.saveStatId) : null, dc: lim(num(a.fixedSaveDc), 1000),
      range: lim(num(a.range), 1e6) };
  });
  // entries without a definition (homebrew gone, D&D Beyond hiccups) are skipped everywhere below, never fatal
  // (item descriptions share one budget, ITEM_DESC: after it, each item keeps a short one, so a big inventory still fits
  // the server's limit on a stored sheet. Handed out by D&D Beyond inventory id, not list order, so moving an item in
  // D&D Beyond doesn't change which texts are cut, and the sync window shows no false differences)
  const descOf = new Map(); let descLeft = ITEM_DESC.total;
  (d.inventory||[]).filter(i => i && i.definition).sort((a, b) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true })).forEach(i => {
    const t = itemText(itemMarks(i.definition.description || i.definition.snippet), descLeft > 0 ? ITEM_DESC.max : ITEM_DESC.short); descLeft -= t.length; descOf.set(i, t); });
  const inventory = (d.inventory||[]).filter(i => i && i.definition).map(i => {
    const x = i.definition;
    const desc = descOf.get(i);
    return {
      id:i.id, defId: x.id, attune: !!x.canAttune, attuned: !!i.isAttuned,
      // hb: a homebrew item, also one a DM made by changing a book item (Menno, 19 Nov: his Harkon's Bite after a boss
      // fight); the Gear tab puts it in Favourites and gifts with its name in the gift colour (§11, H4-10, H4-14)
      hb: x.isHomebrew ? true : undefined,   // defId: what its modifiers name (derive skips those of items not in use)
      name: x.name == null ? '' : String(x.name), type:x.type, filter:x.filterType, sub:x.subType, qty:inRange(i.quantity), equipped:!!i.equipped,
      inPack: i.containerEntityId !== d.id, cont: i.containerEntityId !== d.id ? i.containerEntityId : undefined, isContainer: !!x.isContainer, magic: !!x.magic, rarity:x.rarity,
      // a container's weight multiplier when it isn't 1 (Bag of Holding: 0, its contents weigh nothing; also homebrew
      // containers set up that way on D&D Beyond; Menno, 4 Nov): carriedLb (§11)
      wm: x.isContainer && typeof x.weightMultiplier === 'number' && x.weightMultiplier !== 1 ? x.weightMultiplier : undefined,
      // what a container holds by weight, in pounds, when D&D Beyond gives it (Bag of Holding 500, Backpack 30): the
      // "Inside: … of … kg" line and the full warnings on the Gear tab (§11 contLine)
      cap: x.isContainer && +x.capacityWeight > 0 ? +x.capacityWeight : undefined,
      weight: inRange(x.weight), bundle: x.bundleSize > 1 ? x.bundleSize : 1, damage: x.damage ? x.damage.diceString : null, dmgType: x.damageType,
      props: (x.properties||[]).filter(p => p && typeof p.name === 'string').map(p => p.name + (p.notes ? ' ('+p.notes+')' : '')),
      range: x.range, longRange: x.longRange, attackType: x.attackType, category: x.categoryId,
      ac: x.armorClass, armorType: x.armorTypeId, stealthDis: x.stealthCheck === 2,
      base: x.type && x.filterType === 'Weapon' && x.type !== 'Ammunition' ? x.type : null,   // "Glaive" for "Glaive, +1": masteries and proficiency go by the base weapon
      bonus: (x.grantedModifiers||[]).filter(m => m.type==='bonus' && m.subType==='magic').reduce((a,m) => a+(m.value||0), 0),
      xdmg: (x.grantedModifiers||[]).filter(m => m.type==='damage' && m.dice).map(m => ({dice: m.dice.diceString, type: m.subType})),
      // (back: the charges that come back at dawn when not all of them do: '1d6+4', itemBack above)
      uses: i.limitedUse && i.limitedUse.maxUses != null ? Object.assign({max:inRange(i.limitedUse.maxUses), used:inRange(i.limitedUse.numberUsed)},
        (b => b ? {back: b} : {})(itemBack(i.limitedUse, x.description))) : null,
      // (left out when the description starts with the same words: no need to store them twice; itemSnip, §2)
      text: (snip => desc && flatText(desc).startsWith(snip) ? '' : snip)(clean(x.snippet || x.description).slice(0,260)),
      // the item's own description as plain text (v5), for its tooltip on the Gear tab (§11 itemTip); '' when D&D
      // Beyond has none. Shared with party viewers like the feature texts.
      desc
    };
  });
  // ── Custom items (D&D Beyond → Equipment → Add custom item): a name, quantity, weight (lb), cost (gp), and the
  // player's description and notes, cleaned like any item's (itemText, plain text) and from the same budget. They
  // join the inventory like D&D Beyond's own, marked custom, with ids of their own ("custom-<id>", never a D&D
  // Beyond inventory id). D&D Beyond can keep one inside a container (containerEntityId = that container's inventory
  // id, as for its own items); one whose container isn't in the inventory any more counts as carried on you.
  (Array.isArray(d.customItems) ? d.customItems : []).filter(x => x && x.name).slice(0, 50).forEach((x, i) => {
    // (the player's notes get a section of their own under the description, H4-13)
    const t = itemText(itemMarks([x.description, x.notes && (x.description ? '<p>## {{plain:gear.tip.notes}}</p>' : '') + x.notes].filter(Boolean).join('\n')), descLeft > 0 ? ITEM_DESC.max : ITEM_DESC.short); descLeft -= t.length;
    const cont = x.containerEntityId != null && x.containerEntityId !== d.id && inventory.some(y => y.id === x.containerEntityId && y.isContainer) ? x.containerEntityId : undefined;
    inventory.push({ id: 'custom-' + (String(x.id || '').replace(/\D/g, '').slice(0, 15) || i + 1), custom: true, name: String(x.name).slice(0, 80).replace(/</g, '‹'),
      type: null, filter: 'Other Gear', sub: null, qty: Math.max(0, Math.min(9999, Math.floor(num(x.quantity) == null ? 1 : num(x.quantity)))), equipped: false,
      inPack: cont != null, cont, isContainer: false, magic: false, rarity: null, weight: Math.min(1e6, Math.max(0, num(x.weight) || 0)), bundle: 1,
      damage: null, dmgType: null, props: [], range: null, longRange: null, attackType: null, category: null, ac: null, armorType: null, stealthDis: false,
      base: null, bonus: 0, xdmg: [], uses: null, cost: num(x.cost) > 0 ? num(x.cost) : undefined, text: '', desc: t });
  });
  const masteryOpts = ((d.options||{}).feat||[]).filter(o => o && o.definition && typeof o.definition.name === 'string').map(o => o.definition.name);
  // Battle Master maneuvers: the class options that belong to a "Maneuver…" class feature (componentId = the feature's
  // id). Other class options (Warlock invocations, Metamagic, Elemental Affinity) aren't maneuvers: listing them as
  // such once blanked a Fighter/Warlock's sheet (edge-case hunt, 1 Nov 2026).
  const featName = {}; (d.classes||[]).forEach(c => c && (c.classFeatures||[]).forEach(f => { if (f && f.definition) featName[f.definition.id] = f.definition.name || ''; }));
  const maneuvers = ((d.options||{}).class||[]).filter(o => o && o.definition && /maneuver/i.test(featName[o.componentId] || '')).map(o => ({name:o.definition.name, text: clean(o.definition.description).slice(0,300)}));
  // every class option by name (invocations, Metamagic…), for code that asks "has this character got X" (Agonizing Blast, §8b)
  const classOpts = ((d.options||{}).class||[]).filter(o => o && o.definition && typeof o.definition.name === 'string').map(o => o.definition.name);
  const race = d.race || {};
  // spells, kept compact for the Spells tab. D&D Beyond stores slots *used* only; the app works out the totals.
  // (featCls, above: class-feature id → class name, to tell which class a feature-granted spell belongs to. A spell
  // granted by a class option, Thaumaturgy from the Cleric's Divine Order → Thaumaturge, names the option: its
  // feature is the option's componentId)
  const optFeat = {}; ((d.options||{}).class||[]).forEach(o => { if (o && o.definition) optFeat[o.definition.id] = o.componentId; });
  const spellCls = id => featCls[id] || featCls[optFeat[id]];
  // "2d6 + 3" → "2d6+3"
  const dieStr = dd => dd && dd.diceString ? String(dd.diceString).replace(/\s+/g,'') : null;
  // a modifier's upcast / cantrip steps: [[level, dice], …]
  const ups = m => ((m.atHigherLevels||{}).higherLevelDefinitions||[]).filter(h => h.dice && h.dice.diceString).map(h => [h.level, dieStr(h.dice)]);
  // one D&D Beyond spell entry → the compact spell the Spells tab and castSpell() (§8b) use; from = class or source
  const spellDef = (sp, from) => { const x = sp.definition || {}; const act = x.activation || {}, rng = sp.range || x.range || {}, dur = x.duration || {}, mods = x.modifiers || [];
    const hl = (x.atHigherLevels||{}).higherLevelDefinitions || [], lu = sp.limitedUse && sp.limitedUse.maxUses ? {max: sp.limitedUse.maxUses, used: sp.limitedUse.numberUsed||0, reset: sp.limitedUse.resetType} : null;
    const hm = mods.find(m => m.type==='bonus' && m.subType==='hit-points' && m.die && m.die.diceString);
    return { name:x.name, level:x.level||0, school:x.school, from, ab: abId(sp.spellCastingAbilityId),
      prepared: !!(sp.prepared || sp.alwaysPrepared || (x.level||0) === 0), always: !!sp.alwaysPrepared, slot: !!sp.usesSpellSlot, lu,
      ritual: !!x.ritual, conc: !!x.concentration, castTime: act.activationTime ? act.activationTime+' '+(['','action','no action','bonus action','reaction','','minute','hour','special'][act.activationType]||'') : null,
      range: numOr(rng.rangeValue) || null, origin: rng.origin || null, aoe: rng.aoeType ? [rng.aoeType, rng.aoeValue||0] : null,
      duration: dur.durationInterval ? dur.durationInterval+' '+(dur.durationUnit||'') : (dur.durationType||null),
      save: abId(x.saveDcAbilityId), attack: x.attackType || null,   // attackType 1 melee, 2 ranged
      scale: x.scaleType || null,
      // (#392: damage parts that are a choice, Chromatic Orb's six types, each carry D&D Beyond's restriction "Choose …":
      // they become one part naming every type, ch: 1, so all six fit in the three kept. The rest stay one part each;
      // spellGroups, §8b, tells a sum (Flame Strike) from a choice without the restriction by the spell's text)
      dmg: (() => { const out = [];
        // (also one part: same dice under different conditions, Hunger of Hadar's cold at the start of a turn and acid at
        // its end, as before; same dice under the same condition, or none, stay apart)
        mods.filter(m => m.type==='damage' && m.die && m.die.diceString).forEach(m => { const rs = String(m.restriction || '').trim(), ch = /^choose\b/i.test(rs);
          const same = rs && out.find(g => g.rs && g.dice === dieStr(m.die) && (ch ? g.rs === rs : g.rs !== rs && !/^choose\b/i.test(g.rs)));
          if (same) { same.type += ' / ' + m.subType; same.ch = 1; return; }
          out.push(Object.assign({dice: dieStr(m.die), type: m.subType, up: ups(m)}, ch ? {ch: 1} : {}, {rs})); });
        return out.slice(0,3).map(({rs, ...g}) => g); })(),
      heal: hm ? {dice: dieStr(hm.die), mod: !!hm.usePrimaryStat, up: ups(hm)} : null,
      extra: hl.filter(h => h.typeId===16).map(h => [h.level, h.value||0, h.details||'']),   // extra beams / darts / rays
      higher: !!(x.higherLevelDescription || hl.length || mods.some(m => ups(m).length)),
      text: clean(x.description || x.snippet || '').slice(0,1200) }; };
  // class name for a character-class id
  const clsName = id => ((d.classes||[]).find(c => c.id === id) || {definition:{}}).definition.name || null;
  // never let spell parsing break a sync: anything odd in the data just leaves the lists empty
  let spells = [], slotsUsed = [], pactUsed = [];
  try {
    const lists = (d.classSpells||[]).map(cs => { const list = (cs.spells||[]).filter(sp => sp && sp.definition).map(sp => spellDef(sp, clsName(cs.characterClassId)));
      // a class list where nothing is marked prepared is a "spells known" list (2024 Sorcerer, Bard, Warlock…): all of them are ready
      if (!list.some(x => x.level && x.prepared)) list.forEach(x => { x.prepared = true; });
      return list; });
    // Always-prepared spells D&D Beyond's character answer leaves out (a 2024 Life Domain Cleric's Aid, Bless, Cure
    // Wounds and Lesser Restoration; a Paladin's oath spells): the web app reads them separately, by subclass, into
    // d.dtAlwaysPrepared = [{characterClassId, spells}] (web/sheet-boot.js withExtras). Each joins its class (one this
    // character has) as always prepared, cleaned like any spell (spellDef, noMarkup), unless that class's own list
    // already has it (by name); at most 6 classes and 40 spells each. A class whose read failed comes as {failed: true,
    // keep}: keep is that class's always-prepared spells as the stored character had them (compact already), kept as
    // they were, so a failed read never looks like the spells were removed (review M1, 8 Nov). Added after the
    // "spells known" check above, so they never turn a known list into a prepared one; and after the spells granted
    // by feats and the species, so such a copy (with its own free casts) is the one kept (review L4). Without the key: nothing
    // added.
    const extra = (Array.isArray(d.dtAlwaysPrepared) ? d.dtAlwaysPrepared : []).slice(0, 6).map(x => {
      const cls = x && typeof x === 'object' ? clsName(x.characterClassId) : null; if (!cls) return [];
      const have = new Set((d.classSpells||[]).filter(cs => cs && cs.characterClassId === x.characterClassId)
        .flatMap(cs => (cs.spells||[]).map(sp => sp && sp.definition && sp.definition.name)));
      const fresh = n => typeof n === 'string' && !have.has(n) && have.add(n);
      if (x.failed) return (Array.isArray(x.keep) ? x.keep : []).filter(k => k && typeof k === 'object' && fresh(k.name)).slice(0, 40)
        .map(k => Object.assign({}, k, { from: cls, prepared: true, always: true, alsoFrom: undefined, granted: undefined, it: undefined }));
      return (Array.isArray(x.spells) ? x.spells : []).filter(sp => sp && sp.definition && fresh(sp.definition.name))
        .slice(0, 40).map(sp => Object.assign(spellDef(sp, cls), { prepared: true, always: true })); });
    // A spell from a magic item (a Staff of Healing's Cure Wounds) keeps which item (it.d: the item's definition id, the
    // spell's componentId) and what it costs in charges (it.n: D&D Beyond's maxNumberConsumed; it.min: its
    // minNumberConsumed when the cost goes up with the slot level, 1 charge per level): it's only there while that item is
    // in use, and casting it spends the item's charges (§8b; Menno, 8 Nov: spells from items follow attunement).
    const itemCost = sp => { const lu = sp.limitedUse || {}, n = +lu.maxNumberConsumed, m = +lu.minNumberConsumed;
      return { d: sp.componentId, n: n > 0 && n <= 50 ? n : null, min: m > 0 && m <= 50 && n > m ? m : undefined }; };
    const granted = Object.entries(d.spells||{}).map(([src, list]) => (list||[]).filter(sp => sp && sp.definition).map(sp => Object.assign(spellDef(sp, src==='class' ? (spellCls(sp.componentId) || 'class') : src), {granted: true, prepared: true},
      src === 'item' && sp.componentId != null ? { it: itemCost(sp) } : {})));
    // the same spell from two classes (Cure Wounds: Paladin and Ranger) is listed once; it remembers the other class, and casts with the better ability
    // (and keeps the other copy's free casts: a Tiefling Warlock's Hellish Rebuke, on the Warlock list and once per long rest
    // from the species, #167)
    const seen = new Map();
    spells = [].concat(...lists, ...granted, ...extra).filter(x => { if (!x.name || typeof x.name !== 'string') return false; const first = seen.get(x.name);
      if (first) { if (x.from && x.from !== first.from) (first.alsoFrom = first.alsoFrom || []).push(x.from); if (x.it && !first.it) first.it = x.it; if (x.lu && !first.lu) first.lu = x.lu; return false; } seen.set(x.name, x); return true; });
    slotsUsed = (d.spellSlots||[]).map(x => x.used||0); pactUsed = (d.pactMagic||[]).map(x => x.used||0);
  } catch(e) { console.warn('spells skipped', e); }
  return fitData(noMarkup({
    v:DATA_V, syncedAt: new Date().toISOString(), ddbModified: d.dateModified || null,   // D&D Beyond's own time of its last change (§21 nudge)
    id:d.id, name:d.name, url: d.readonlyUrl, avatar: d.decorations && d.decorations.avatarUrl,
    xp:d.currentXp||0, inspiration: !!d.inspiration, gender:d.gender, age:d.age, hair:d.hair,
    hp:{base:d.baseHitPoints, bonus:d.bonusHitPoints, override:d.overrideHitPoints, removed:d.removedHitPoints||0, temp:d.temporaryHitPoints||0},
    stats:(d.stats||[]).map(s=>s.value), bonusStats:(d.bonusStats||[]).map(s=>s.value), overrideStats:(d.overrideStats||[]).map(s=>s.value),
    // walking speed in feet; anything but a number of 0 or more counts as 30 (#126: "Move up to NaN m")
    race:{name: race.fullName, walk: (w => Number.isFinite(w) && w >= 0 ? w : 30)(race.weightSpeeds && race.weightSpeeds.normal && String(race.weightSpeeds.normal.walk ?? '').trim() !== '' ? +race.weightSpeeds.normal.walk : NaN),
      traits:(race.racialTraits||[]).map(t=>t && t.definition).filter(t=>t && typeof t.name === 'string' && !t.hideInSheet && !t.hideOnDetailsPage && t.displayConfiguration && t.displayConfiguration.RACIALTRAIT===1)
        .map(t=>({name:t.name, text:richText(t.description, 1000)}))},
    // (ftext: a 2014 background's own feature, Acolyte's Shelter of the Faithful, as plain text: the Traits tab said
    // "an Origin feat", the 2024 rule; AppTester-04 check, 8 Nov)
    background: d.background && d.background.definition ? {name:d.background.definition.name, feat:d.background.definition.featureName,
      ftext: d.background.definition.featureName ? richText(d.background.definition.featureDescription, 800) || undefined : undefined} : null,
    classes, mods, actions, customActions, inventory, masteryOpts, maneuvers, classOpts, spells, slotsUsed, pactUsed,
    // (hide: D&D Beyond's "disguised feats", tagged __DISGUISE_FEAT: campaign hooks every 2024 sheet carries, Hero's
    // Journey Boon, Dark Bargain, Faction Renown…, empty until the DM grants one. Hidden on the Traits tab while
    // nothing in them is picked or granted; kept in the list, so code asking "has this feat" still sees every name.)
    feats:(d.feats||[]).filter(f=>f && f.definition && typeof f.definition.name === 'string').map(f => { const x = f.definition, id = x.id;
      const disguised = (x.categories||[]).some(t => t && t.tagName === '__DISGUISE_FEAT');
      const opts = optsOf((d.options||{}).feat, id);
      const granted = !!opts || ((d.choices||{}).feat||[]).some(ch => ch && ch.componentId === id && ch.optionValue != null)
        || ['modifiers', 'actions', 'spells'].some(k => ((d[k]||{}).feat||[]).some(m => m && m.componentId === id));
      return { name:x.name, text:richText(x.description || x.snippet, 1000), opts, hide: disguised && !granted || undefined }; }),
    currency: d.currencies || {},
    // D&D Beyond's "Ignore coin weight" setting (Preferences): coins then weigh nothing in Carrying (§11 carriedLb;
    // AppTester-04 check, 8 Nov: 1,038 coins added 9.3 kg D&D Beyond doesn't count)
    noCoinWt: !!(d.preferences && d.preferences.ignoreCoinWeight) || undefined,
    campaign: d.campaign ? d.campaign.name : null,
    conditions: (d.conditions||[]).map(c=>c.id),
    exhaustion: ((d.conditions||[]).find(c => c.id === 4) || {}).level || 0,   // D&D Beyond's exhaustion level (§12b)
    creatures: (d.creatures||[]).filter(x => x && x.definition).slice(0, 12).map(compactCreature),   // companions (§12c)
    customTools: (d.characterValues||[]).filter(v=>v.typeId===34 && String(v.valueTypeId)==='2103445194').map(v=>({id:+v.valueId, level:v.value}))
  }));
}

// ── derive(): DATA → D ─────────────────────────────────────────────────────────────────────────────────────
// The class / species modules (CLASS_MODULES) this character uses: classes by name, others by their match(c).
// Takes DATA (c); empty when src/classes.js isn't loaded.
function activeModules(c){
  const names = new Set(c.classes.map(k => k.name));
  return Object.entries(typeof CLASS_MODULES === 'object' ? CLASS_MODULES : {})
    .filter(([k, m]) => m.match ? m.match(c) : names.has(k)).map(([, m]) => m);
}
// DATA → D: every number the sheet shows (scores, saves, skills, AC, speed, weapons, class module numbers).
// Pure; callers re-run it (Object.assign(D, derive(DATA))) when the inventory changes, e.g. after ➕ Add item.
function derive(c){
  const sgn = n => (n>=0?'+':'') + n;
  const totalLevel = c.classes.reduce((a,k)=>a+k.level,0);
  const pb = 2 + Math.floor((totalLevel-1)/4);
  const lvl = name => (c.classes.find(k=>k.name===name)||{level:0}).level;
  // multiclass: proficiencies from a non-starting class's core traits only grant weapons + light/medium armor + shields
  const nonStartCore = new Set(c.classes.filter(k=>!k.starting && k.coreId).map(k=>k.coreId));
  // Magic items count only while in use: equipped, and attuned when they need it (D&D Beyond sends the modifiers of
  // every item it holds, a Cloak of Protection in the pack included). Modifiers of items not in the list are kept.
  const inv = c.inventory || [], inUse = i => i.equipped && (!i.attune || i.attuned);
  // (c.goneDefs: items D&D Beyond holds but the player dropped here, §2: held, so their modifiers go too)
  const itemsHeld = new Set(inv.map(i => i.defId).concat(c.goneDefs || [])), itemsOn = new Set(inv.filter(inUse).map(i => i.defId));
  // (m.nomc: a starting-class-only modifier of a class taken later, compact; c.fxMods: the item effects the player
  // turned on, §11 itemFxMods, #627: item modifiers like D&D Beyond's, so the same in-use rule applies to them)
  const mods = c.mods.concat(c.fxMods || []).filter(m => !m.nomc && !(nonStartCore.has(m.comp) && m.type==='proficiency' && /saving-throws$|^choose-|heavy-armor/.test(m.sub)))
    .filter(m => !(m.src === 'item' && m.comp != null && itemsHeld.has(m.comp) && !itemsOn.has(m.comp)));
  // is there a modifier of this type and subtype (e.g. 'proficiency', 'stealth')?
  const has = (type, sub) => mods.some(m => m.type===type && m.sub===sub);
  // total of the flat 'bonus' modifiers with this subtype (dice bonuses are left out)
  const bonusSum = sub => mods.filter(m=>m.type==='bonus' && m.sub===sub && !m.dice).reduce((a,m)=>a+(+(m.fixed!=null?m.fixed:m.value)||0),0);

  const score = {}, mod = {};
  ABIL.forEach((a,i) => {
    const ov = c.overrideStats[i];
    score[a] = ov ? +ov || 10 : (+c.stats[i]||10) + (+c.bonusStats[i]||0) + bonusSum(ABIL_SLUG[a]+'-score');
    // a floor ("Strength at least 15", an item effect's set-min, #627) raises the score, never lowers it
    score[a] = mods.filter(m => m.type === 'set-min' && m.sub === ABIL_SLUG[a]+'-score').reduce((t, m) => Math.max(t, +(m.fixed != null ? m.fixed : m.value) || 0), score[a]);
    mod[a] = Math.floor((score[a]-10)/2);
  });
  const statById = id => mod[ABIL[id-1]] || 0;   // D&D Beyond stat ids: 1 STR … 6 CHA

  const saveAll = bonusSum('saving-throws');   // Ring / Cloak of Protection and the like
  const saves = ABIL.map(a => { const p = has('proficiency', ABIL_SLUG[a]+'-saving-throws'); return {a, name:ABIL_NAME[a], prof:p, bonus: mod[a] + (p?pb:0) + saveAll + bonusSum(ABIL_SLUG[a]+'-saving-throws')}; });
  // Advantage and disadvantage from passive features (#189): D&D Beyond's advantage / disadvantage modifiers, each
  // {mode, sub, rs, who}. An empty restriction (rs '') sets the roll (Cloud Rune: Sleight of Hand and Deception), one
  // with a restriction is a hint on the roll card (Brave: "to avoid or end the Frightened condition"); edgeFor() in
  // 12b-conditions.js matches them to a roll. Sheets saved before #189 have no rs: left out (edgesKnown false, the
  // Halfling module's Brave row stands in, src/classes.js).
  const edges = mods.filter(m => (m.type === 'advantage' || m.type === 'disadvantage') && typeof m.rs === 'string' && m.sub)
    .map(m => ({ mode: m.type === 'advantage' ? 'adv' : 'dis', sub: m.sub, rs: m.rs, who: m.who || m.label || '', src: m.src }));
  const edgesKnown = mods.some(m => typeof m.rs === 'string');
  // the Stats tab's line under the saves: every save-wide one with a restriction ("Advantage on saving throws to avoid
  // or end the Frightened condition (Brave)"); older sheets: the old Brave guess
  const saveNotes = edgesKnown
    ? edges.filter(e => e.sub === 'saving-throws' && e.rs).map(e => e.mode === 'adv' ? '{{plain:sheet.stats.saveAdvWhen when='+e.rs.replace(/\.$/, '')+' who='+(e.who || 'a feature')+'}}' : '{{plain:sheet.stats.saveDisWhen when='+e.rs.replace(/\.$/, '')+' who='+(e.who || 'a feature')+'}}')
    : mods.filter(m=>m.type==='advantage' && m.sub==='saving-throws').length ? ['Advantage on saves vs Frightened (Brave)'] : [];
  // Danger Sense (Barbarian 2, both editions): D&D Beyond's "advantage on Dexterity saving throws" from a class feature
  // (AppTester-04 check, 8 Nov: it wasn't said anywhere). The roll sheet of a DEX save says it too (src/classes.js).
  const dangerSense = mods.some(m => m.type === 'advantage' && m.sub === 'dexterity-saving-throws' && m.src === 'class');
  if (dangerSense) saveNotes.push('{{plain:sheet.stats.dangerSense}}');

  // Jack of All Trades (D&D Beyond: half-proficiency on ability checks): half the proficiency bonus, rounded down, on a
  // check that doesn't add it already. 2024 rules: skill checks only (the feature says "a skill proficiency you
  // lack"); 2014: every ability check, so raw checks and initiative too (checkBonus, initiative below).
  const jack = has('half-proficiency', 'ability-checks') ? Math.floor(pb/2) : 0;
  const jackEd = (c.classes.find(k => k.name === 'Bard') || c.classes.find(k => k.starting) || {}).ed || 2024;
  // A skill's own bonuses: flat ones, and an ability's modifier (the 2024 Cleric's Thaumaturge adds WIS to Arcana and
  // Religion, the Druid's Magician WIS to Arcana or Nature, both "minimum of +1": m.min1, compact). mods is already
  // without the modifiers of items not in use (unequipped, or not attuned when they need it).
  const skillExtra = s => mods.filter(m => m.type === 'bonus' && m.sub === s && !m.dice).reduce((t, m) => t + (m.statId ? (m.min1 ? Math.max(1, statById(m.statId)) : statById(m.statId)) : (m.fixed != null ? m.fixed : (m.value || 0))), 0);
  // A flat bonus to ability checks (Harkon's Bite, a Stone of Good Luck: D&D Beyond's "ability-checks", or
  // "strength-ability-checks" for one ability; H4-11, 18 Nov: only the saving-throw half used to count). Every check
  // gets it: skills, plain checks and initiative (a Dexterity check). checkNotes: who gives it, for the Stats tab's line
  // for people rolling their own dice (the ability tiles show the modifier, not this).
  const itemName = m => ((c.inventory || []).find(i => i.defId != null && i.defId === m.comp) || {}).name || '';
  const checkMods = mods.filter(m => m.type === 'bonus' && !m.dice && /^(?:(strength|dexterity|constitution|intelligence|wisdom|charisma)-)?ability-checks$/.test(m.sub));
  const checkAdd = a => checkMods.filter(m => m.sub === 'ability-checks' || m.sub === ABIL_SLUG[a]+'-ability-checks').reduce((t, m) => t + (+(m.fixed != null ? m.fixed : m.value) || 0), 0);
  const checkNotes = checkMods.map(m => { const n = +(m.fixed != null ? m.fixed : m.value) || 0, ab = m.sub === 'ability-checks' ? '' : ABIL_NAME[ABIL.find(a => ABIL_SLUG[a]+'-ability-checks' === m.sub)] || '';
    return n ? '{{plain:sheet.stats.checkBonusFrom bonus='+sgn(n)+' what='+(ab ? ab+' checks' : 'ability checks')+' who='+(itemName(m) || 'a feature')+'}}' : ''; }).filter(Boolean);
  const skills = SKILLS.map(([name,a]) => {
    const s = slug(name); const exp = has('expertise', s); const prof = exp || has('proficiency', s);
    const extra = skillExtra(s) + checkAdd(a), half = !prof && jack ? jack : 0;
    return {name, a, prof, exp, jack: half || undefined, extra: extra || undefined, bonus: mod[a] + (exp ? 2*pb : prof ? pb : half) + extra};
  });
  // a plain ability check's bonus (Quick roll, the ability bubbles): the modifier, plus Jack of All Trades on 2014 rules
  // and any flat bonus to ability checks (above)
  const checkBonus = Object.fromEntries(ABIL.map(a => [a, mod[a] + (jackEd === 2014 ? jack : 0) + checkAdd(a)]));
  // the items whose bonus the saves already hold (Cloak and Ring of Protection), named under the saves (H4-11)
  const saveFrom = [...new Set(mods.filter(m => m.type === 'bonus' && !m.dice && /saving-throws$/.test(m.sub) && (+(m.fixed != null ? m.fixed : m.value) || 0)).map(itemName).filter(Boolean))];
  // senses from the species and class (Darkvision 60 ft. → 18 m): the best range of each, in metres
  const senses = [];
  mods.filter(m => /^set-base$|^sense$/.test(m.type) && /^(darkvision|blindsight|tremorsense|truesight)$/.test(m.sub) && +(m.value || m.fixed) > 0).forEach(m => {
    const name = m.sub[0].toUpperCase() + m.sub.slice(1), ft = +(m.value || m.fixed), had = senses.find(x => x.name === name);
    if (!had) senses.push({ name, ft }); else had.ft = Math.max(had.ft, ft); });
  const sk = n => skills.find(s=>s.name===n).bonus;

  const conLevelHp = mod.con * totalLevel;
  // per-level hit points: a class feature's count its class's levels (m.cls, compact); a feat's or species' every level.
  // Data saved before cls was kept: a class modifier on a sheet with Draconic Resilience is that one (Sorcerer levels).
  const draconic = c.classes.some(k => k.name === 'Sorcerer' && (k.features || []).some(f => f.name === 'Draconic Resilience'));
  const perLevelHp = mods.filter(m => m.type === 'bonus' && m.sub === 'hit-points-per-level' && !m.dice)
    .reduce((t, m) => t + (+(m.fixed != null ? m.fixed : m.value) || 0) * (m.cls ? lvl(m.cls) : m.src === 'class' && draconic ? lvl('Sorcerer') : totalLevel), 0);
  // (at most a million: an absurd homebrew number never shows as Infinity; fuzz test of 8 Nov)
  const hpMax = Math.min(1e6, (+c.hp.override || 0) || ((+c.hp.base||0) + conLevelHp + (+c.hp.bonus||0) + perLevelHp));
  const hpCur = Math.max(0, hpMax - (+c.hp.removed || 0));

  // armour
  const eq = c.inventory.filter(i=>i.equipped);
  const armor = eq.find(i=>i.armorType && i.armorType<=3);
  const shield = eq.find(i=>i.armorType===4);
  let ac = 10 + mod.dex;
  // (an armour without its AC, odd homebrew: 10, not NaN; fuzz test of 8 Nov)
  if (armor) { const aac = +armor.ac || 10; ac = (+armor.bonus||0) + (armor.armorType===1 ? aac + mod.dex : armor.armorType===2 ? aac + Math.min(mod.dex,2) : aac); }
  else {   // Unarmored Defense / Draconic Resilience: 10 + DEX + another ability, whichever set is best
    // (#392: a Monk's, the WIS one, only without a shield; a Barbarian's CON one takes a shield)
    const ua = mods.filter(m => m.type==='set' && m.sub==='unarmored-armor-class' && m.statId && !(shield && m.statId === 5)).map(m => 10 + mod.dex + statById(m.statId));
    // Draconic Resilience from the feature itself (#180: the AppTester-05 Draconic Sorcerer's answer carries no
    // modifier for it, so the sheet said 10 + DEX): 2024 (SRD 5.2) 10 + DEX + CHA, 2014 13 + DEX
    const drac = c.classes.find(k => k.name === 'Sorcerer' && (k.features || []).some(f => f.name === 'Draconic Resilience'));
    if (drac) ua.push(drac.ed === 2014 ? 13 + mod.dex : 10 + mod.dex + mod.cha);
    if (ua.length) ac = Math.max(ac, ...ua);
  }
  if (shield) ac += (+shield.ac || 2) + (+shield.bonus||0);
  ac += bonusSum('armor-class');

  // initiative: DEX + bonuses that add an ability (CHA is taken to be Rakish Audacity), proficiency (Alert) or a number
  const initMods = mods.filter(m=>m.type==='bonus' && m.sub==='initiative');
  // (Jack of All Trades on 2014 rules: initiative is a Dexterity check that doesn't add the proficiency bonus, unless Alert does)
  const initJack = jackEd === 2014 && jack && !initMods.some(m => m.pbBonus) ? jack : 0;
  const initiative = mod.dex + initJack + checkAdd('dex') + initMods.reduce((a,m)=>a + (m.statId ? statById(m.statId) : m.pbBonus ? pb : (m.fixed||m.value||0)),0);
  const initNote = [initMods.some(m=>m.statId===6) && 'Rakish Audacity adds your CHA ('+sgn(mod.cha)+')',
    initMods.some(m=>m.pbBonus) && (c.feats.some(f=>f.name==='Alert') ? 'Alert' : 'A feature')+' adds your proficiency bonus ('+sgn(pb)+')',
    initJack && '{{plain:sheet.stats.jackInit bonus='+sgn(initJack)+'}}'].filter(Boolean).join('; ');
  // walking speed in feet; Unarmored Movement only counts with no armour and no shield
  const speedFt = (c.race.walk||30) + bonusSum('speed') + (!armor && !shield ? bonusSum('unarmored-movement') : 0);
  // a weapon's range "24/96 m", "24 m" without a long range, "–" for a homebrew weapon with none ("NaN/NaN m" before)
  const rangeM = w => { const a = +w.range > 0 ? ftToM(+w.range) : 0, b = +w.longRange > 0 ? ftToM(+w.longRange) : 0;
    return a ? a + (b && b !== a ? '/' + b : '') + ' m' : '–'; };

  // weapons
  // weapon masteries picked on D&D Beyond come as "Longsword (Sap)": base weapon → mastery
  const masteries = {};
  c.masteryOpts.forEach(n => { const m = n.match(/^(.+) \((\w+)\)$/); if (m && MASTERY_WORDS.includes(m[2])) masteries[m[1]] = m[2]; });
  // Weapon masteries are a 2024 rule: a character on 2014 rules (every class) without a Weapon Mastery feature or pick
  // gets no "Vex: not picked" hint on its weapons (AppTester-04 check, 8 Nov: D&D Beyond's newer item list carries the
  // mastery on every weapon, also for a 2014 character)
  const masteryOK = c.masteryOpts.length > 0 || c.classes.some(k => k.ed !== 2014 || (k.features || []).some(f => f.name === 'Weapon Mastery'));
  // Archery fighting style: bonus to ranged attack rolls
  const archery = mods.filter(m=>m.type==='bonus' && m.sub==='ranged-weapon-attacks').reduce((a,m)=>a+(m.value||0),0);
  // proficient with this weapon: simple / martial category, or the base weapon by name
  const profWith = w => (w.category===1 && has('proficiency','simple-weapons')) || (w.category===2 && has('proficiency','martial-weapons')) || has('proficiency', slug(w.base || w.name));
  // Monk Martial Arts: unarmed strikes and Monk weapons (simple melee, martial melee with Light) may use DEX and the Martial Arts die,
  // only without armour and a shield (both editions; #392). In armour the Unarmed Strike stays (Flurry of Blows uses
  // it) with STR and 1 + STR damage, and Monk weapons roll their own die.
  const monk0 = lvl('Monk'), maOff = !!(armor || shield), monk = maOff ? 0 : monk0, maDie = monk ? MA_DIE(monk, (c.classes.find(k => k.name === 'Monk') || {}).ed) : 0;
  const monkWeapon = w => monk0 && w.attackType !== 2 && (w.category === 1 || (w.category === 2 && w.props.includes('Light'))) && !w.props.some(p => /^(Heavy|Two-Handed)/.test(p));
  // one entry per weapon name (an equipped copy wins over a spare); ranged weapons first, then equipped ones
  const seen = new Set(); const weapons = [];
  c.inventory.filter(i=>i.damage && i.filter==='Weapon').sort((a,b)=>(b.equipped-a.equipped)).forEach(w => {
    if (seen.has(w.name)) return; seen.add(w.name);
    const ranged = w.attackType===2; const finesse = w.props.some(p=>p.startsWith('Finesse'));
    const mw = monkWeapon(w);
    const a = ranged ? 'dex' : finesse ? (mod.dex>=mod.str?'dex':'str') : mw && monk ? (mod.dex>mod.str?'dex':'str') : 'str';   // a tie goes to STR for Monk weapons (Rage counts)
    const mb = w.bonus||0;   // magic +1/+2/+3 (D&D Beyond, or added in this app)
    const wd = String(w.damage||'').match(/^(\d+)d(\d+)$/), dice = mw && monk && wd && +wd[1] === 1 && maDie > +wd[2] ? '1d'+maDie : w.damage;
    const hit = mod[a] + (profWith(w)?pb:0) + (ranged?archery:0) + mb;
    const thrown = w.props.some(p=>p.startsWith('Thrown'));
    const vers = (w.props.find(p=>p.startsWith('Versatile'))||'').match(/\((.+)\)/);
    weapons.push({
      name:w.name, ranged, finesse, light: w.props.some(p=>p==='Light'), a, hit, dice, monkWeapon: mw, dmgMod: mod[a] + mb, dmgType:w.dmgType, added: !!w.added,
      versatile: vers ? vers[1] : null, equipped: w.equipped,
      range: ranged ? rangeM(w) : (thrown ? '1.5 m, thrown '+rangeM(w) : w.props.includes('Reach') ? '3 m (reach)' : '1.5 m'),
      thrownHit: thrown ? mod[a] + (profWith(w)?pb:0) + mb : null,
      mastery: masteries[w.base || w.name] || masteries[w.name] || null, base: w.base || w.name, xdmg: w.xdmg || [], twoHanded: w.props.some(p => /^Two-Handed/.test(p)),
      ammoKind: ranged && w.props.some(p => /^Ammunition/.test(p)) ? (/crossbow/i.test(w.base||w.name) ? 'Bolt' : /sling/i.test(w.base||w.name) ? 'Bullet' : /blowgun/i.test(w.base||w.name) ? 'Needle' : 'Arrow') : null,
      masteryOnItem: masteryOK ? (w.props.find(p=>MASTERY_WORDS.includes(p))||null) : null,
      props: w.props.filter(p=>!MASTERY_WORDS.includes(p) && !/^Range|^Ammunition/.test(p))
    });
  });
  weapons.sort((x,y)=> (y.ranged - x.ranged) || (y.equipped - x.equipped));
  let unarmed = {name:'Unarmed Strike', hit: mod.str+pb, flat: 1+mod.str};
  if (monk0) {   // Martial Arts: a real attack with a die, STR or DEX (in armour: STR, 1 + STR, no die)
    const a = monk && mod.dex > mod.str ? 'dex' : 'str';
    weapons.push({ name:'Unarmed Strike', ranged:false, finesse:!!monk, light:false, a, hit: mod[a]+pb, dice: monk ? '1d'+maDie : '', dmgMod: mod[a] + (monk ? 0 : 1), dmgType:'Bludgeoning', equipped:true,
      versatile:null, range:'1.5 m', thrownHit:null, mastery:null, base:'Unarmed Strike', xdmg:[], twoHanded:false, masteryOnItem:null, props:['Martial Arts'], unarmed:true, monkWeapon:true });
    unarmed = null;
  }

  // class / species modules (#classes) add their own numbers on top of these defaults; each derive(x) gets
  // x = { c, lvl, act, actRe, ed, mod, pb, sgn, ftToM }. attacksPerAction keeps the highest, so Extra Attack never stacks.
  const act = n => c.actions.find(a=>a.name===n);
  // the first action whose name matches a RegExp: for features whose exact D&D Beyond name we haven't seen yet
  // (Cleric, Druid, Wizard, the 2014 classes), so the modules match loosely
  const actRe = re => c.actions.find(a => re.test(a.name));
  // a class's rules edition (2014 or 2024; data from before v4 counts as 2024, see upgradeData §2)
  const ed = name => ((c.classes.find(k => k.name === name) || {}).ed) || 2024;
  // the character's edition, for rules that aren't one class's (hit dice on a long rest): its starting class's
  const edAll = ed((c.classes.find(k => k.starting) || c.classes[0] || {}).name);
  const modular = { rogue:0, fighter:0, sneakDice:0, attacksPerAction:1, secondWind:null, actionSurge:null, superiorityDice:null,
    maneuvers:[], maneuverDC:0, luck:false };
  const x = { c, lvl, act, actRe, ed, mod, pb, sgn, ftToM };
  activeModules(c).forEach(m => { if (!m.derive) return; const o = m.derive(x) || {};
    Object.entries(o).forEach(([k,v]) => { modular[k] = k==='attacksPerAction' ? Math.max(modular[k]||1, v||1) : v; }); });
  // attacks a class feature makes (Soulknife's Psychic Blades): added after the inventory's weapons, never replacing
  // one of the same name (an item called the same keeps its place)
  activeModules(c).forEach(m => { if (!m.weapons) return; (m.weapons(x) || []).forEach(w => { if (w && !weapons.some(y => y.name === w.name)) weapons.push(w); }); });
  // Actions with a roll that aren't weapons or spells, for the Combat tab (§10 featActsCard): D&D Beyond actions that
  // deal damage by themselves (Breath Weapon, its dice as D&D Beyond scales them) and the player's custom actions.
  // Each: {key, name, text, act, dice, dmgMod, type, hit (null: no attack roll), save {ab, dc} (dc null when D&D
  // Beyond can't tell), custom, range}. A D&D Beyond action spends its own counter when rolled (§10 featRoll).
  const featActs = (c.actions || []).filter(a => a.roll && a.roll.dice).map(a => ({ key: 'a-' + slug(a.name), name: a.name, text: a.text || '', act: a.act,
      dice: a.roll.dice, dmgMod: 0, type: a.roll.type, hit: null,
      save: a.roll.save ? { ab: ABIL[a.roll.save - 1], dc: a.roll.dc || 8 + pb + (a.roll.dcAb ? statById(a.roll.dcAb) : 0) } : null }))
    .filter((x, i, l) => ABIL.includes((x.save || {}).ab || 'str') && l.findIndex(y => y.key === x.key) === i)
    .concat((c.customActions || []).map(a => { const st = a.stat ? statById(a.stat) : 0;
      return { key: 'c-' + a.id, name: a.name, text: a.text || '', act: a.act, custom: true, dice: a.dice || null, type: a.type || null,
        dmgMod: (a.flat || 0) + (a.kind === 1 && a.stat ? st : 0),
        hit: a.atk ? st + (a.prof ? pb : 0) + (a.toHit || 0) : null,
        save: a.save ? { ab: ABIL[a.save - 1], dc: a.dc || (a.stat ? 8 + pb + st : null) } : null,
        range: a.range > 0 ? ftToM(a.range) : null }; }));
  const feats = c.feats.map(f=>f.name);
  const savage = feats.includes('Savage Attacker');
  const ammo = c.inventory.filter(i=>/^Arrows?$/.test(i.name)).reduce((a,i)=>a+i.qty,0);

  const nextXp = XP_TABLE[totalLevel] || null;
  // "Fighter 5 (Battle Master) / Rogue 2" for the header; subclass names lose any "(…)" suffix
  const line = c.classes.map(k => k.name+' '+k.level+(k.sub?' ('+k.sub.replace(/\s*\(.*\)/,'')+')':'')).join(' / ');

  const profs = {
    armor: ['light','medium','heavy'].filter(t=>has('proficiency',t+'-armor')).map(t=>t[0].toUpperCase()+t.slice(1)).concat(has('proficiency','shields')?['Shields']:[]),
    weapons: (has('proficiency','simple-weapons')?['Simple']:[]).concat(has('proficiency','martial-weapons')?['Martial']:[]),
    tools: [...new Set(mods.filter(m=>(m.type==='proficiency' || m.type==='expertise') && !/^choose-/.test(m.sub) && /tools|set|kit|supplies/.test(m.sub)).map(m=>m.label)
      .concat((c.customTools||[]).filter(t=>t.level>=3).map(t=>TOOL_IDS[t.id]||('Tool #'+t.id))))],
    // tools with Expertise (a Rogue's Thieves' Tools): twice the proficiency bonus (§11 toolBonus; AppTester-04 check,
    // 8 Nov: Thieves' Tools rolled +9, not +13). Expertise counts as proficiency too, so they're in tools as well.
    toolExp: [...new Set(mods.filter(m=>m.type==='expertise' && /tools|set|kit|supplies/.test(m.sub)).map(m=>m.label))],
    langs: [...new Set(mods.filter(m=>m.type==='language').map(m=>m.label))],
    // defences (D&D Beyond parity, 30 Oct): damage types and conditions from race, class, feats and the magic items
    // in use (resistance: half damage; immunity: none, or the condition can't take hold; vulnerability: double)
    resist: [...new Set(mods.filter(m=>m.type==='resistance' && m.label).map(m=>m.label))],
    immune: [...new Set(mods.filter(m=>m.type==='immunity' && m.label).map(m=>m.label))],
    vuln: [...new Set(mods.filter(m=>m.type==='vulnerability' && m.label).map(m=>m.label))]
  };

  // the lowest d20 that crits on a weapon or unarmed attack: Champion's Improved Critical (19) / Superior Critical (18)
  const featNames = new Set(c.classes.flatMap(k => (k.features || []).map(f => f.name)));
  const critMin = featNames.has('Superior Critical') ? 18 : featNames.has('Improved Critical') ? 19 : 20;
  // heavy armour worn with "Stealth: Disadvantage" (D&D Beyond's stealthCheck 2): a disadvantage edge on Stealth (#189)
  if (armor && armor.stealthDis) edges.push({ mode: 'dis', sub: 'stealth', rs: '', who: armor.name || 'Armor', src: 'item' });
  return { c, sgn, ed: edAll, edOf: ed, totalLevel, pb, score, mod, saves, saveAll, saveNotes, saveFrom, checkNotes, edges, edgesKnown, skills, sk, hpMax, hpCur, ac, armor, shield, initiative, initNote, critMin,
    speedFt, speedM: ftToM(speedFt), weapons, unarmed, masteries, archery, ...modular,
    savage, ammo, nextXp, line, profs, feats, jack, jackEd, checkBonus, featActs,
    // Disciple of Life (Life Domain): D&D Beyond's bonus to healing spells, 2; the slot's level is added when cast (§8b)
    discipleLife: mods.filter(m => m.type === 'bonus' && m.sub === 'spell-group-healing').reduce((t, m) => t + (+(m.fixed != null ? m.fixed : m.value) || 0), 0),
    senses: senses.map(s => ({ name: s.name, m: ftToM(s.ft) })),
    passive: {perception: 10+sk('Perception'), investigation: 10+sk('Investigation'), insight: 10+sk('Insight')},
    hitDice: c.classes.map(k=>({die:'d'+k.hitDie, total:k.level, used:k.used, cls:k.name})),
    campaignFeats: c.feats.filter(f=>CAMPAIGN_FEATS.includes(f.name)),
    // (an empty disguised feat, hide, isn't shown: compact)
    realFeats: c.feats.filter(f=>!f.hide && !CAMPAIGN_FEATS.includes(f.name) && !/Ability Score Improvements$/.test(f.name))
  };
}


