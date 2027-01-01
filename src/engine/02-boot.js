// ── §2 Boot: parse the data, derive the sheet, resources, theme words, small helpers ───────────────────────
// Runs once at load, top to bottom. Reads the page's data script (<script id="<PACK.id>-data">), upgrades and
// compacts it into DATA, merges items added in the app, and derives D (read-only sheet numbers).
// Defines: DATA, DATA_V, DATA_OLD, STORE_SFX, D, MODS, RES (every tracked resource: module ones, automatic counters, spell
//   slots, free casts), SPELL, THEME, SKIN, WORD, FIRST_NAME, INITIALS, AVATAR, and helpers used everywhere: esc, sgn, $, ls,
//   itemKey, ddbQty, itemCharges, slotsFor, keepAdded, ADD_MAX, ADD_ID, addPlain, addBody, addTime, addIdTime, addList, addClean, addRows,
//   addSettle, addSpend, ADDM0, addedMoved, GEAR_FACTS, gearBit, keepGear, gearView, gearFlat, gearEff, GEAR, gearMoved, GIFTS, giftsClean, gifted, giftLeft, applyGear, itemsOf, mergeAdded, hpMaxOf, ddbImg, fillTpl, autoKey, spellBy,
//   spellItem, itemSpellOn, spellReady, canRitual, bookRitual, spellStats, resBy, resFind, resWord, srcTag.
// Uses: PACK (#pack), THEMES (#themes), GIFTS_U (server/pb_hooks/gifts_utils.js, tools/build.js), compact(), derive(), activeModules(), ABIL, slug (§1),
//   ftText() (§8b, a function declaration, so hoisted).
// Order-sensitive: RES is filled here before §3 builds the play state from it; esc is defined near the end, so code
//   above it that runs at load (the automatic counters) has its own escaper. ADDED is reassigned in §3 and §11.
// Sheet data format. Bump DATA_V when compact() starts keeping something new, and add a step to upgradeData()
// so older saved data still works (missing fields get safe defaults; the menu suggests a sync).
//   v1  first format            v2  actions keep their activation type (act); traits/feats keep paragraphs, lists and tables
//   v3  items keep their base weapon, magic +N bonus and extra damage (Flame Tongue…)
//   v4  classes keep their rules edition (ed: 2014 or 2024)
//   v5  items keep their own description as plain text (desc), for their tooltips on the Gear tab
const DATA_V = 5;
// Brings stored DATA from an older format up to DATA_V with safe defaults. Mutates d; d.vFrom keeps the old version.
function upgradeData(d){
  const from = d.v || 1;
  if (from < 2) { (d.actions||[]).forEach(a => { if (!('act' in a)) a.act = null; }); }
  if (from < 3) { (d.inventory||[]).forEach(i => { if (!('xdmg' in i)) { i.base = null; i.xdmg = []; i.bonus = i.bonus || 0; } }); }
  // before v4 the engine only knew the 2024 rules: keep them until a sync says otherwise
  if (from < 4) { (d.classes||[]).forEach(k => { if (!k.ed) k.ed = 2024; }); }
  // (v5: nothing to fill in. An item without desc shows its facts only in its tooltip, §11 itemTip, until a sync)
  d.vFrom = from; d.v = DATA_V; return d;
}
// The data script holds this page's compact DATA, or (web app, first open) D&D Beyond's raw JSON, compacted here.
const DATA_IN = JSON.parse(document.getElementById(PACK.id+'-data').textContent), DATA_RAW = !!(DATA_IN && DATA_IN.data && 'success' in DATA_IN);
const DATA = upgradeData(DATA_RAW ? compact(DATA_IN) : DATA_IN);
const DATA_OLD = DATA.vFrom < DATA_V;   // saved before the newest format: some details only appear after a sync
// Items added in this app that aren't in D&D Beyond yet (Gear → ➕ Add item). They live in the play state (S.added,
// so they follow the tracker to other devices) and join DATA.inventory as if D&D Beyond had them, marked added:true.
// Each remembers how many D&D Beyond had when it was added (had); once a sync shows more, it's in D&D Beyond: dropped.
const DDB_INV = DATA.inventory;
// Item name → comparison key, so "Leather Armor" and "Leather", "Longsword, +1" and "+1 Longsword" match
const itemKey = n => String(n||'').toLowerCase().replace(/[’']/g,'').replace(/\barmou?r\b/g,'').replace(/[^a-z0-9]+/g,' ').trim().split(' ').filter(Boolean).sort().join(' ');
// How many of an item D&D Beyond itself lists (ignores items added in the app).
const ddbQty = n => { const k = itemKey(n); return DDB_INV.filter(i => itemKey(i.name) === k).reduce((a,i) => a+(i.qty||1), 0); };
// Added items that D&D Beyond doesn't have yet (the rest were entered there and synced in): those are dropped.
// (an item missing its props list, from an old or hand-edited tracker, gets an empty one: it blanked the sheet before)
// Entries of the same name and had count together, in the order they were added (at, then id): entry k drops once
// D&D Beyond lists had + the qty of entries 1..k, so of two Ropes added separately only the first goes when one is
// entered (spec of 10 Nov: before, both went). The ones left then count from there: their had goes up by what dropped,
// so running this again drops nothing more (it runs on every load and merge, §3 normalizeState).
// (qty: how many D&D Beyond lists; the Sync window asks for a version that isn't in yet, §21)
const keepAdded = (list, qty = ddbQty) => {
  const ok = (Array.isArray(list) ? list : []).filter(a => a && a.inv && typeof a.inv.name === 'string')
    .map(a => Array.isArray(a.inv.props) ? a : Object.assign({}, a, { inv: Object.assign({}, a.inv, { props: [] }) }));
  const id = i => String(ok[i].inv.id);
  const ord = ok.map((a, i) => i).sort((i, j) => (+ok[i].at || 0) - (+ok[j].at || 0) || (id(i) < id(j) ? -1 : id(i) > id(j) ? 1 : i - j));
  const grp = {}, drop = new Set();
  ord.forEach(i => { const a = ok[i], had = +a.had || 0, g = grp[a.inv.name + '|' + had] || (grp[a.inv.name + '|' + had] = { n: 0, gone: 0 }), q = +a.inv.qty || 1;
    g.n += q;
    if (qty(a.inv.name) >= had + g.n) { g.gone += q; drop.add(i); } else if (g.gone) ok[i] = Object.assign({}, a, { had: had + g.gone }); });
  return ok.filter((a, i) => !drop.has(i));
};
// ── Added items on two devices: S.addm (Menno's go, 10 Nov 2026; spec claude/spec-added-merge.md v2) ──
// Why: S.added (a list) merged as one field, so when two phones changed it, one phone's whole list replaced the
// other's and its added items were gone (also after a D&D Beyond sync). Now each added item is its own entry of the map
// S.addm, merged entry by entry like the other maps (§3 MAP_KEYS: the newest change wins):
//   addm[id] = the entry ({inv, had, at, find?, pick?, entered?}) plus t, its last change time; or a tombstone
//   {gone: time} once it was removed with ×, so another phone can't bring it back. Each value carries its own time
//   because an older page (a tab open across the update) merges addm as one plain field and drops the per-entry
//   change times in S.at: addSettle puts them back from these.
// S.added stays, as a slim mirror of addm for older pages (tabs open across the update): the live entries in the order
// they were added, with only what an older page needs to list them and put them on its change list (ADD_SLIM: id, name,
// count, equipped, kind; had, at, find, pick, entered). Slim to save room: the play record's server limit is 256 KB
// (UTF-8 bytes, 1763500000_bigger_play.js; independent review of 10 Nov: with full copies, 50 magic weapons and a busy
// tracker came to 109 KB, over the 100 KB limit of then).
// It's rebuilt after every change and merge. ADDED (below) is the full list from addm, which this page uses.
// Tombstones go 30 days after their time, on every device alike (the time is in the value). Caps: ➕ Add item and Found
// something? stop at 50 live entries (ui: then they ask to enter some in D&D Beyond and sync); the stored map keeps up
// to 60, so two phones that both added offline near the limit merge without losing any (live); 100 tombstones (gone,
// the oldest go first). An item's description: 260 characters at most (text, as invFrom §11 cuts it).
const ADD_MAX = { ui: 50, live: 60, gone: 100, text: 260 }, ADD_KEEP = 30 * 864e5, ADD_ID = /^add-[a-z0-9]{1,24}$/;
const ADD_SLIM = ['id', 'name', 'qty', 'equipped', 'filter', 'added'];
// JSON with sorted keys (§3 canon isn't defined yet when this runs at load)
const addCanon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(j => [j, x[j]])) : x));
// A clean copy of a stored value: plain JSON only (strings, finite numbers, true / false / null, short lists, small
// objects with plain keys, three levels at most), strings without markup ("<" → "‹": the tracker is shown to the
// party) and short (an item's description ADD_MAX.text characters, anything else 120). undefined: dropped.
// An item's properties (props) are texts only: derive() (§1) calls text functions on them (26 Dec 2026).
// (toString and valueOf as stored keys: such a value can't be turned into text, which stopped the sheet too)
function addPlain(v, d, k){
  if (k === 'props') return (Array.isArray(v) ? v : []).filter(x => typeof x === 'string').slice(0, 20).map(x => addPlain(x));
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') return v.replace(/</g, '‹').slice(0, k === 'text' ? ADD_MAX.text : 120);
  if (d >= 3 || typeof v !== 'object') return undefined;
  if (Array.isArray(v)) return v.slice(0, 20).map(x => addPlain(x, d + 1)).filter(x => x !== undefined);
  const o = {}; Object.keys(v).slice(0, 40).forEach(j => { if (!/^[A-Za-z][A-Za-z0-9]{0,23}$/.test(j) || j === 'toString' || j === 'valueOf') return; const x = addPlain(v[j], d + 1, j); if (x !== undefined) o[j] = x; });
  return o;
}
// an entry as stored (from storage, the db, another device or an older page) → a clean one with id, or null
function addBody(v, id){
  if (!v || typeof v !== 'object' || Array.isArray(v) || !v.inv || typeof v.inv !== 'object' || Array.isArray(v.inv)) return null;
  const inv = addPlain(v.inv, 1); if (typeof inv.name !== 'string' || !inv.name.trim()) return null;
  inv.id = id; inv.added = true; if (!Array.isArray(inv.props)) inv.props = [];
  delete inv.xdmg;   // (an item added here never has extra damage dice; odd ones, from a Move code, stopped the sheet)
  const n = x => (Number.isFinite(+x) && +x > 0 ? Math.round(+x) : 0);
  const b = { inv, had: n(v.had), at: n(v.at) };
  ['find', 'pick'].forEach(k => { if (typeof v[k] === 'string') b[k] = addPlain(v[k], 1); });
  if (v.entered === true) b.entered = true;
  if (n(v.spent)) b.spent = n(v.spent);   // uses taken into its count at a sync (addSpend): a gift counts from before them (§2 mergeAdded)
  if (n(v.t)) b.t = n(v.t);
  return JSON.stringify(b).length <= 1500 ? b : null;
}
// a value's own change time: t of an entry, gone of a tombstone
const addTime = v => (v ? +(v.gone || v.t) || 0 : 0);
// the time in an id this app made ('add-' + Date.now() in base 36 + 4 random characters, invFrom §11); 0 for others
const addIdTime = id => { const m = /^add-([a-z0-9]{8})[a-z0-9]{4}$/.exec(id); return m ? parseInt(m[1], 36) : 0; };
// a short stable hash (FNV-1a) for ids that have to be made up
const addHash = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
// S.added (a list, from an older page or a tracker from before addm) → [[id, clean entry]]. An entry without a good id,
// or with one already used above it (a hand-made tracker), gets 'add-h' + a hash of the entry and its place in the list,
// the same on every device.
function addList(list){
  const out = [], seen = new Set();
  (Array.isArray(list) ? list : []).slice(0, 400).forEach((a, i) => {
    let id = a && a.inv && typeof a.inv.id === 'string' && ADD_ID.test(a.inv.id) && !seen.has(a.inv.id) ? a.inv.id : '';
    if (!id) { id = 'add-h' + addHash(addCanon(a) + '|' + i); while (seen.has(id)) id += 'x'; }
    const b = addBody(a, id); if (b) { seen.add(id); out.push([id, b]); } });
  return out;
}
// A clean addm map (no change times involved, so the same on every device): good ids only, clean entries, tombstones
// with a time and younger than 30 days; at most 60 live entries (the first added) and 100 tombstones (the newest); the
// live ones that D&D Beyond lists now dropped (keepAdded, no tombstone needed: every device drops them alike).
function addClean(src){
  const live = [], gone = [], cut = Date.now() - ADD_KEEP;
  if (src && typeof src === 'object' && !Array.isArray(src)) Object.keys(src).slice(0, 600).forEach(id => { const v = src[id];
    if (!ADD_ID.test(id) || !v || typeof v !== 'object') return;
    if ('gone' in v) { const g = +v.gone; if (Number.isFinite(g) && g > cut) gone.push([id, { gone: Math.round(g) }]); return; }
    const b = addBody(v, id); if (b) live.push(b); });
  const ord = (a, b) => a.at - b.at || (a.inv.id < b.inv.id ? -1 : a.inv.id > b.inv.id ? 1 : 0);
  const out = {}; keepAdded(live.sort(ord).slice(0, ADD_MAX.live)).forEach(b => { out[b.inv.id] = b; });
  // a gift received (add-g<gift id>, §11 giftsSettle) that is dropped (D&D Beyond lists it now) leaves a tombstone, so
  // the next load of the gift rows doesn't add it again; its time is one after the entry's own, the same on every device
  live.forEach(b => { const g = (b.t || b.at) + 1; if (/^add-g/.test(b.inv.id) && !out[b.inv.id] && g > cut) gone.push([b.inv.id, { gone: g }]); });
  gone.sort((a, b) => b[1].gone - a[1].gone || (a[0] < b[0] ? -1 : 1)).slice(0, ADD_MAX.gone).forEach(([id, v]) => { if (!out[id]) out[id] = v; });
  return out;
}
// an entry as the mirror has it: only ADD_SLIM of its item, no t
const addSlim = b => { const o = Object.assign({}, b, { inv: {} }); delete o.t; ADD_SLIM.forEach(k => { if (k in b.inv) o.inv[k] = b.inv[k]; }); return o; };
// the live entries of a clean map, in the order they were added, without t; mirror: slim (S.added)
const addRows = (m, mirror) => Object.keys(m || {}).filter(id => m[id] && m[id].inv).map(id => m[id])
  .sort((a, b) => a.at - b.at || (a.inv.id < b.inv.id ? -1 : a.inv.id > b.inv.id ? 1 : 0))
  .map(b => { if (mirror) return addSlim(b); const o = Object.assign({}, b, { inv: Object.assign({}, b.inv) }); delete o.t; return o; });
// Settles a tracker s (its at: clean numbers): s.addm cleaned and s.added rebuilt from it, after
//   • a tracker from before addm (or one whose addm is broken): each S.added entry becomes an entry with t = its own at;
//   • per-entry change times an older page's merge dropped are put back from the values' own (t, gone);
//   • an older page's change: it changed only the mirror. Seen when the mirror differs from addm and s.at.added is newer
//     than every addm time (this page stamps addm entries after added, §3 stampChanges, so its own copies never look
//     like that; and a merged copy's mirror is rebuilt before this runs, §3 mergeState). Then its change is taken at its
//     time: an entry not in addm is added (unless its id's time is older than the 30-day cutoff: then it was removed
//     and its tombstone has gone, so it stays removed), a changed one is taken (its slim facts over the full entry).
//     A live entry missing from the mirror is NOT removed: the older page may simply have an older list, and a find
//     lost for good is worse than an item removed there coming back (fixable with ×; independent review, 10 Nov).
//     That older page shows it removed until the list changes elsewhere.
// Changes s in place. Runs inside normalizeState (§3) and on this device's stored tracker at load (ADDM0 below).
function addSettle(s){
  const at = s.at, by = s.by && typeof s.by === 'object' && !Array.isArray(s.by) ? s.by : {}, cut = Date.now() - ADD_KEEP;
  const own = !!s.addm && typeof s.addm === 'object' && !Array.isArray(s.addm), m = {};
  if (own) Object.keys(s.addm).slice(0, 600).forEach(id => { const v = s.addm[id];
    if (ADD_ID.test(id) && v && typeof v === 'object' && !Array.isArray(v)) m[id] = 'gone' in v ? { gone: +v.gone || 0 } : v; });
  const list = addList(s.added);
  if (!own) list.forEach(([id, b]) => { m[id] = Object.assign(b, { t: b.at || at.added || 0 }); });
  Object.keys(m).forEach(id => { const f = 'addm.' + id, e = addTime(m[id]); if (!(at[f] > 0) && e > 0) at[f] = e; });
  const ta = +at.added || 0;
  if (own && ta > 0 && ta > Math.max(0, ...Object.keys(at).filter(k => k.slice(0, 5) === 'addm.').map(k => at[k]), ...Object.values(m).map(addTime))) {
    const bare = b => addCanon(addSlim(b));
    const cur = addClean(m), was = Object.fromEntries(addRows(cur, true).map(b => [b.inv.id, bare(b)])), mir = Object.fromEntries(list.map(([id, b]) => [id, bare(b)]));
    if (addCanon(was) !== addCanon(mir)) list.forEach(([id, b]) => { const old = cur[id];
      if (old && old.gone || old && was[id] === mir[id] || !old && id in m && !(m[id] && m[id].inv)) return;
      if (!old && addIdTime(id) && addIdTime(id) < cut) return;
      // (a changed one: the mirror's slim facts over the full entry, so the item keeps its damage, description…)
      const v = old ? Object.assign({}, old, addSlim(b), { inv: Object.assign({}, old.inv, addSlim(b).inv) }) : b;
      m[id] = Object.assign(v, { t: ta }); at['addm.' + id] = ta; });
  }
  s.addm = addClean(m);
  Object.keys(at).forEach(k => { if (k.slice(0, 5) === 'addm.' && !(k.slice(5) in s.addm)) delete at[k]; });
  Object.keys(by).forEach(k => { if (k.slice(0, 5) === 'addm.') delete by[k]; });   // (no makers kept for entries: §3 stampChanges)
  // addm as one field has a change time too, the newest of its entries': an older page merges it as one plain field,
  // and without a time it keeps whichever copy is larger as JSON, its own older one included, for ever (a write loop
  // with this page, which puts the newer entries back each time: two-device fuzz test, 10 Nov). With it, the newer wins.
  const newest = Math.max(0, ...Object.values(s.addm).map(addTime)); if (newest) at.addm = newest; else delete at.addm;
  s.added = addRows(s.addm, true);
}
// What this page adds to its localStorage keys (tracker §3, notes §17), so three sheets of the same character on one
// device never share a key: your own sheet (''), someone's sheet shared with you ('-view-<record id>') and your
// private copy of one (web/sheet-boot.js, ?copy=1: '-copy-<original's record id>'). All three have the same PACK.id
// and DATA.id. The copy's "Delete copy" removes every key containing its suffix. UI_KEY (§3) stays shared on purpose.
const STORE_SFX = window.SHEET.mine === false ? '-view-'+window.SHEET.character.id
  : window.SHEET.copy ? '-copy-'+window.SHEET.copy : '';
// This device's saved added items (addm) and their change times, read before the play state, so a sync keeps them
// (§3 freshState starts from these, like the Grow plan's PLAN0); none for a shared sheet: the owner's list comes with
// their tracker. ADDED: the live ones, in the order they were added, with their descriptions.
// Uses at the table of added items that D&D Beyond doesn't list at all (a candle lit, an oil flask poured before it was
// entered there), taken into the entries when a sync starts the play state over: S.spent resets then, but the entries
// stay until D&D Beyond lists them, so without this a used-up candle came back at its full count after the sync (found
// 10 Nov while writing the added-items spec). m: the clean addm, changed in place; spent: the old tracker's S.spent
// (keyed by item name, as the change list reads it); at: the change times, set for each entry changed. Takes from the
// entries of that name in the order they were added. An entry used up becomes a tombstone (so another phone can't bring
// it back), the others lose that many from their count. An item D&D Beyond does list stays as before: spent resets and
// its count follows D&D Beyond's (the spec's "counters stay as today").
// grew (a sync of some parts, §21 addTyped): only these use names, whose count went up on D&D Beyond in this sync, though it
// lists them; topped-up ones stay as they are.
function addSpend(m, spent, at, grew){
  if (!spent || typeof spent !== 'object' || Array.isArray(spent)) return;
  const now = Date.now();
  Object.keys(spent).forEach(name => { let left = Math.trunc(+spent[name]); if (!left || !Number.isFinite(left) || (grew ? left < 0 || !grew.includes(name) : ddbQty(name)) || name.toLowerCase() === 'ball bearings') return;   // (a bag counts as one, itemLeft)
    const rows = addRows(m).filter(b => (grew ? useKey(b.inv.name) : b.inv.name) === name);
    if (left < 0) {   // topped up at the table (bumpCounter counts a find into S.spent below zero while an added entry counts): the first entry gets them
      if (rows.length) { const id = rows[0].inv.id, q = Math.max(1, Math.floor(+rows[0].inv.qty) || 1);
        m[id] = Object.assign({}, m[id], { inv: Object.assign({}, m[id].inv, { qty: Math.min(q - left, 999) }), t: now }); at['addm.' + id] = now; }
      return; }
    rows.forEach(b => { if (left < 1) return;
      const id = b.inv.id, q = Math.max(1, Math.floor(+b.inv.qty) || 1), take = Math.min(q, left); left -= take;
      m[id] = q > take ? Object.assign({}, m[id], { inv: Object.assign({}, m[id].inv, { qty: q - take }), spent: (+m[id].spent || 0) + take, t: now }) : { gone: now };
      at['addm.' + id] = now; }); });
}
const ADDM0 = (() => { const none = { addm: {}, at: {} }; if (window.SHEET.mine === false) return none;
  try { const s = JSON.parse(localStorage.getItem(PACK.id+'-play-'+DATA.id+STORE_SFX)); if (!s || typeof s !== 'object') return none;
    const c = { addm: s.addm, added: s.added, at: {} };
    Object.keys(s.at && typeof s.at === 'object' ? s.at : {}).forEach(k => { const t = +s.at[k]; if ((k === 'added' || k.slice(0, 5) === 'addm.') && Number.isFinite(t) && t > 0) c.at[k] = t; });
    addSettle(c);
    if (s.stamp !== DATA.syncedAt) { addSpend(c.addm, s.spent, c.at); c.addm = addClean(c.addm); }   // a sync is starting S over (§3): take the uses along
    delete c.at.added; return { addm: c.addm, at: c.at };
  } catch(_) { return none; } })();
let ADDED = addRows(ADDM0.addm);
// Dropped and unequipped gear (Gear tab, Menno 3 Nov: "my spare dagger got thrown in a lava river"). Dungeon Tracker
// never writes to D&D Beyond, so these are play state laid over D&D Beyond's items, never an edit of them. Not S.spent:
// spent means "used up" for consumables (eaten, drunk, fired), and lost things can come back (Gear → Lost or left
// behind → Get it back), so the two counts stay apart. The layer lasts until the next sync: any sync, of all or of
// some parts, clears it, so items show up and follow D&D Beyond's equipped flag (Menno, 17 Nov: "the item should just
// show up and follow the equip status of D&D Beyond"; before, a mark outlived every sync while D&D Beyond's entry
// stayed the same). Between syncs, once D&D Beyond's entry changes (or it's gone), D&D Beyond wins and the local change
// is dropped too, so nothing is counted twice.
// S.gear is flat, one entry per fact, keyed "<D&D Beyond inventory id>:<fact>": lost (how many of that entry are gone),
// eq (equipped here), at (attuned here, 1 / 0: Gear → Attune / End attunement, Menno 8 Nov; only for items that need
// attunement), q / e / a (D&D Beyond's quantity, equipped and attuned flags when the change was made; a only on items
// that need attunement, and a record without it, from before 8 Nov, still counts). Flat so two devices merge
// fact by fact (§3 mergeState): drops on both add up like S.spent, while equipped is the later change (independent
// review, 3 Nov 2026); attuned too. Within one sync a fact is never deleted, only set: Get it back writes lost 0, equipping
// back writes eq equal to D&D Beyond's and attuning back at, so another device's change to the same item still merges with it (a deleted fact
// would win as the newer change and wipe theirs; follow-up review, 4 Nov). A sync starts over with only the facts
// that still do something (freshState, §3), so the map stays small.
// keepGear(map, compact) → a clean flat copy, ids sorted: known D&D Beyond entries only, counts whole and within
// 0..quantity, entries whose q / e / a no longer match D&D Beyond dropped. compact: also leave out what changes nothing
// (lost 0, eq and at as D&D Beyond has them, and records with none left). Anything else (a tracker from the db, a Move
// code, at on an item that needs no attunement) is dropped. Records of an older test build ({ id: {q, e, lost, eq} })
// are read too.
const GEAR_FACTS = ['q', 'e', 'a', 'lost', 'eq', 'at'];
// a stored attunement fact (1 / 0, or true / false from a hand-made tracker) → 1 / 0, or null for anything else
const gearBit = v => v === 1 || v === true ? 1 : v === 0 || v === false ? 0 : null;
const keepGear = (g, compact) => { const out = {};
  if (!g || typeof g !== 'object' || Array.isArray(g)) return out;
  const items = new Map(DDB_INV.map(i => [String(i.id), i])), recs = new Map();
  const put = (id, f, v) => { if (!items.has(id)) return; if (!recs.has(id)) recs.set(id, {}); recs.get(id)[f] = v; };
  Object.keys(g).forEach(k => { const m = /^(.{1,40}):(q|e|a|lost|eq|at)$/.exec(k); if (m) return put(m[1], m[2], g[k]);
    const v = g[k]; if (v && typeof v === 'object' && !Array.isArray(v)) GEAR_FACTS.forEach(f => { if (f in v) put(k, f, v[f]); }); });
  [...recs.keys()].sort().forEach(id => { const i = items.get(id), r = recs.get(id);
    const q = Math.max(0, Math.floor(+i.qty || 0)), e = !!i.equipped, att = i.attune ? (i.attuned ? 1 : 0) : null;
    if (+r.q !== q || r.e !== e) return;   // D&D Beyond changed this item since: its numbers win
    // (attuned or not on D&D Beyond since: the same; an a that isn't 0 / 1 counts as missing, like a record from before it)
    const hasA = att != null && gearBit(r.a) != null;
    if (hasA && gearBit(r.a) !== att) return;
    const hasLost = 'lost' in r, lost = Math.min(q, Math.max(0, Math.floor(Number.isFinite(+r.lost) ? +r.lost : 0))), hasEq = typeof r.eq === 'boolean';
    const at = att == null ? null : gearBit(r.at), hasAt = at != null;
    if (compact ? !lost && !(hasEq && r.eq !== e) && !(hasAt && at !== att) : !hasLost && !hasEq && !hasAt) return;
    out[id+':q'] = q; out[id+':e'] = e;
    if (att != null && (hasA || hasAt)) out[id+':a'] = att;
    if (compact ? lost : hasLost) out[id+':lost'] = lost;
    if (compact ? hasEq && r.eq !== e : hasEq) out[id+':eq'] = r.eq;
    if (compact ? hasAt && at !== att : hasAt) out[id+':at'] = at; });
  return out; };
// a clean flat map (keepGear's) → records { id: {q, e, lost?, eq?} }; records → a compact flat map; and the layer that
// counts: a flat map's records with only the facts that change something
const gearView = g => { const out = {}; Object.keys(g || {}).forEach(k => { const c = k.lastIndexOf(':'), id = k.slice(0, c); (out[id] = out[id] || {})[k.slice(c + 1)] = g[k]; }); return out; };
const gearFlat = recs => { const out = {}; Object.entries(recs || {}).forEach(([id, r]) => Object.entries(r).forEach(([f, v]) => { out[id+':'+f] = v; })); return keepGear(out, true); };
const gearEff = g => gearView(keepGear(g, true));
// This device's saved layer, read before the play state (like ADDED) so a sync of some parts keeps it; a shared sheet gets its
// owner's with their tracker. GEAR is always the layer that counts (gearEff).
let GEAR = gearEff((() => { if (window.SHEET.mine === false) return null;
  // (a saved tracker from before a full sync starts over without its marks, so items follow D&D Beyond; Menno, 17 Nov)
  try { const s = JSON.parse(localStorage.getItem(PACK.id+'-play-'+DATA.id+STORE_SFX)); return s && s.stamp === DATA.syncedAt ? s.gear : null; } catch(_) { return null; } })());
// does the play state's gear (S.gear, flat) differ from GEAR, the layer the inventory was built with?
const gearMoved = () => JSON.stringify(gearEff(S.gear)) !== JSON.stringify(GEAR);
// do the play state's added items (S.addm) differ from ADDED, the list the inventory was built with?
const addedMoved = () => JSON.stringify(addRows(S.addm)) !== JSON.stringify(ADDED);
// ── Gifts between party members (#801; spec: project doc claude/give-items-spec.md; server: gifts.pb.js) ──────
// GIFTS: this character's gift rows as the server last gave them, {in, out, asks} (window.SHEET.gifts.list, which
// web/sheet-boot.js fetches and keeps on the device; none for a public visitor, a private copy or a test sheet). The
// giver's sheet takes what is left of each gift off the item it came from (giftLeft), counted by the server's own
// giftsLeft (server/pb_hooks/gifts_utils.js, put in the engine as GIFTS_U by tools/build.js), so both agree. The
// receiver's accepted gifts are ordinary added items (S.addm, add-g<gift id>; §11 giftsSettle). Replaced in §11.
const giftsClean = l => { const ok = a => (Array.isArray(a) ? a : []).filter(r => r && typeof r === 'object' && typeof r.id === 'string' && typeof r.src === 'string');
  l = l && typeof l === 'object' ? l : {}; return { in: ok(l.in), out: ok(l.out), asks: ok(l.asks) }; };
let GIFTS = giftsClean(window.SHEET.gifts && window.SHEET.gifts.list);
// was any of item src (an inventory id) given from here? giftLeft: what is left of it with nowQty of it, given or not
const gifted = src => GIFTS.out.some(r => r.src === src);
const giftLeft = (src, nowQty) => GIFTS_U.giftsLeft(GIFTS.out.filter(r => r.src === src), nowQty).left;
// D&D Beyond's items with the layer applied: fewer of a stack (dropped, or given to a party member), equipped or not,
// attuned or not; an entry with all of it dropped or given is out (it shows under Lost or left behind). Copies, so
// DDB_INV stays as D&D Beyond has it. (An entry D&D Beyond itself lists with none, only unequipped here, stays.)
const applyGear = (gear = GEAR) => DDB_INV.map(i => { const id = String(i.id), r = gear[id], g = gifted(id); if (!r && !g) return i;
  return Object.assign({}, i, { qty: (g ? giftLeft(id, i.qty) : i.qty||0) - ((r && r.lost)||0), equipped: r && 'eq' in r ? r.eq : i.equipped, attuned: r && 'at' in r && i.attune ? !!r.at : i.attuned }); })
  .filter(i => !(((gear[String(i.id)] || {}).lost || gifted(String(i.id))) && i.qty <= 0));
// Rebuilds DATA.inventory = D&D Beyond's items (with the gear layer) + the ones added in the app (copies, so edits
// don't leak back; one given away in full is out, a part given counts less). DATA.goneDefs (not saved: non-enumerable) lists the item definitions now fully gone, so derive()
// drops their modifiers too (a lost or given Cloak of Protection stops protecting).
// (and DATA.fxMods, not saved either: the modifiers of the item effects the player turned on, §11 itemFxMods, #627)
// (an added item given away counts from its own count before the uses a sync took into it, a.spent: a use at the
// table is play, not a removal, so it never lowers the gift itself; the uses then come off what is left)
// itemsOf: the same for any added items, gear layer and item effects, changing nothing (hpMaxOf, below)
const itemsOf = (added, gear, ifx) => { const inv = applyGear(gear), inventory = inv.concat(added.map(a => Object.assign({}, a.inv, gifted(a.inv.id) ? { qty: giftLeft(a.inv.id, a.inv.qty + (+a.spent || 0)) - (+a.spent || 0) } : {})).filter(i => i.qty > 0 || !gifted(i.id)));
  return { inventory, fxMods: itemFxMods(inventory, ifx), goneDefs: DDB_INV.filter(i => !inv.some(x => x.id === i.id)).map(i => i.defId) }; };
const mergeAdded = () => { const x = itemsOf(ADDED, GEAR, fxIfx()); DATA.inventory = x.inventory;
  ['fxMods', 'goneDefs'].forEach(k => Object.defineProperty(DATA, k, { value: x[k], enumerable: false, writable: true, configurable: true })); };
// The HP maximum that belongs to tracker s, from its own added items, gear layer and item effects (clean ones, §3
// normalizeState). Not D.hpMax: that is this page's, which is another one while the page loads (the item effects aren't
// in yet) and for a tracker from another device (#1275: a reload made 60 of 60 into 48 of 60). The last answers are kept.
const HP_MAX = new Map();
const hpMaxOf = s => { const added = addRows(s.addm), gear = gearEff(s.gear), k = JSON.stringify([added, gear, s.ifx, GIFTS.out]);
  if (!HP_MAX.has(k)) { if (HP_MAX.size > 7) HP_MAX.clear(); HP_MAX.set(k, derive(Object.assign({}, DATA, itemsOf(added, gear, s.ifx))).hpMax); }
  return HP_MAX.get(k); };
mergeAdded();
const D = derive(DATA);
const MODS = activeModules(DATA);
// ── Resources ──────────────────────────────────────────────────────────────────────────────────────────────
// Limited-use resources, from the modules (#classes). Keys live flat in S, so they must not clash with core keys.
// RES grows below: automatic counters, spell slots, Pact Magic, free casts.
const CORE_KEYS = ['stamp','part','hp','temp','insp','dsS','dsF','cond','exh','arrows','potions','spent','hd','hdl','coins','coinLog','fired','base','conc','active','added','addm','gear','at','pet','by','ifx','cmb'];
const RES = MODS.flatMap(m => m.resources ? m.resources(D) : []).filter(Boolean).filter(r => {
  if (CORE_KEYS.includes(r.key)) { console.warn('resource key clashes with play state:', r.key); return false; } return true; });
// Fill D&D Beyond {{template}} snippets in feature text, e.g. {{modifier:wis@min:1#unsigned}}, {{5*classlevel}},
// {{(modifier:dex+classlevel)#signed}}, {{savedc:wis}}. lv = the owning class's level; ex.limiteduse / ex.scalevalue when
// known (a number, or a die like "1d8"). Arithmetic is parsed here (no eval). Anything unknown reads "some".
// Flags: @min:N, @max:N, @roundup (else rounds down), #signed. Returns the text with every {{…}} replaced.
function fillTpl(t, lv, ex){
  ex = ex || {};
  const words = { classlevel: lv, characterlevel: D.totalLevel, proficiency: D.pb, limiteduse: ex.limiteduse, scalevalue: ex.scalevalue };
  // + - * / and brackets over numbers (a small recursive-descent parser; throws on anything else)
  const calc = src => { let i = 0; const peek = () => src[i], num = () => { const m = src.slice(i).match(/^\d+(\.\d+)?/); if (!m) throw 0; i += m[0].length; return +m[0]; };
    const atom = () => { if (peek() === '(') { i++; const v = expr(); if (src[i++] !== ')') throw 0; return v; } if (peek() === '-') { i++; return -atom(); } return num(); };
    const term = () => { let v = atom(); while (peek() === '*' || peek() === '/') v = src[i++] === '*' ? v * atom() : v / atom(); return v; };
    const expr = () => { let v = term(); while (peek() === '+' || peek() === '-') v = src[i++] === '+' ? v + term() : v - term(); return v; };
    const v = expr(); if (i !== src.length) throw 0; return v; };
  return String(t||'').replace(/\{\{([^}]+)\}\}/g, (all, body) => {
    const m = body.match(/^(.*?)((?:[@#][\w:-]+)*)$/), flags = m[2], e = m[1].replace(/\s+/g, '');
    if (e === 'scalevalue' && typeof ex.scalevalue === 'string') return ex.scalevalue;   // a die: "1d8"
    let ok = true;
    const src = e.replace(/savedc:(\w+)/g, (_, a) => 8 + D.pb + (D.mod[a]||0)).replace(/modifier:(\w+)/g, (_, a) => '('+(D.mod[a]||0)+')')
      .replace(/[a-z]+/g, w => typeof words[w] === 'number' ? '('+words[w]+')' : (ok = false, '0'));
    let v; try { v = ok ? calc(src) : NaN; } catch (_) { v = NaN; }
    if (!isFinite(v)) return 'some';
    v = /@roundup/.test(flags) ? Math.ceil(v) : Math.floor(v);
    const mn = flags.match(/@min:(-?\d+)/), mx = flags.match(/@max:(-?\d+)/);
    if (mn) v = Math.max(+mn[1], v); if (mx) v = Math.min(+mx[1], v);
    return /#signed/.test(flags) ? (v >= 0 ? '+' : '')+v : String(v);
  });
}
// Automatic counters: any limited-use action from D&D Beyond that no module already tracks becomes a resource
// (key x_<slug>, made unique). Max uses: D&D Beyond's number, else the ability modifier (min 1), else the proficiency
// bonus. reset 1 = short rest; anything else (long rest, dawn…) is treated as a long rest.
// A module can adjust one without taking it over (autos in src/classes.js): its rest rule, a pool, buttons, a toggle.
// Why not a module resource: the maximum and the used count stay D&D Beyond's, whatever name or formula it uses.
// More than 10 uses (Sorcery Points) show as a pool (−5 / −1 / +1) instead of a row of pips.
// The automatic resource key for a D&D Beyond action name, as the loop below makes it (before any clash suffix).
const autoKey = name => 'x_'+slug(name);
// module overrides for automatic counters: [{test(name), fn}] from every active module's autos (a key is an exact
// action name or a RegExp source, matched whole)
const AUTOS = MODS.flatMap(m => Object.entries(m.autos || {}).map(([k, fn]) => { let re = null; try { re = new RegExp('^(?:'+k+')$'); } catch(_) {}
  return { test: n => n === k || !!(re && re.test(n)), fn }; }));
(() => {
  const claimed = new Set(RES.flatMap(r => [r.name, ...(r.terms||[])]));
  const used = new Set(RES.map(r => r.key));
  (DATA.actions||[]).forEach(a => {
    if (claimed.has(a.name)) return;
    let max = a.max || 0;
    // a fixed number plus an ability modifier ("1 + your Charisma modifier", 2014 Divine Sense): both are set
    if (max && a.statUses) max = Math.max(1, max + (D.mod[ABIL[a.statUses-1]] || 0));
    if (!max && a.statUses) max = Math.max(1, D.mod[ABIL[a.statUses-1]] || 0);
    if (!max && a.pbUses) max = D.pb;
    if (!max) return;
    let key = 'x_'+slug(a.name); while (used.has(key) || CORE_KEYS.includes(key)) key += '_';
    used.add(key); claimed.add(a.name);
    const short = a.reset === 1;
    const owner = DATA.classes.find(k => k.features.some(f => a.name === f.name || a.name.startsWith(f.name+':') || f.name.startsWith(a.name)));
    const lv = owner ? owner.level : D.totalLevel;
    // What {{limiteduse}} and {{scalevalue}} mean here: {{limiteduse}} and "{{scalevalue}} times" are the use count;
    // any other {{scalevalue}} is the class's die where we know it (Monk Martial Arts, Bard Bardic Inspiration).
    const cls = owner ? owner.name : '', die = cls === 'Monk' ? '1d'+MA_DIE(lv, owner.ed) : cls === 'Bard' ? 'd'+(lv >= 15 ? 12 : lv >= 10 ? 10 : lv >= 5 ? 8 : 6) : undefined;
    const fill = t => fillTpl(String(t||'').replace(/\{\{scalevalue\}\}(?= times)/g, String(max)), lv, { limiteduse: max, scalevalue: die });
    const text = ftText(fill(a.text)).replace(/\s+/g,' ').trim();
    const res = { key, name:a.name, emoji:'🔋', max, used: Math.min(max, a.used||0), auto:true, short: short ? 'all' : 0, pool: max > 10 || undefined,
      unit:[a.name, '{{plain:sheet.trackers.usesUnit name='+a.name+'}}'], terms:[a.name], ddb:'{{plain:sheet.trackers.ddbActions name='+a.name+'}}' };
    // a module's override (autos): merged on top; terms are added to, never replaced, so the action stays claimed
    const ov = AUTOS.filter(o => o.test(a.name)).reduce((acc, o) => Object.assign(acc, o.fn(D, (owner && owner.ed) || 2024, a, key) || {}), {});
    const terms = res.terms.concat(ov.terms || []);
    Object.assign(res, ov, { key, max, used: res.used, terms });
    // the rest rule after the override: what comes back when (an override with its own desc says it itself)
    const back = res.short === 'all' ? '{{sheet.trackers.backShortRest}}' : res.short ? '{{sheet.trackers.backSomeShortRest n='+res.short+'}}' : '{{sheet.trackers.backLongRest}}';
    if (!ov.desc) Object.assign(res, resText(text, back));
    terms.forEach(t => claimed.add(t));
    RES.push(res);
  });
})();
// A counter's text on the Combat tab: D&D Beyond's words, then what comes back when, as a paragraph of its own (Menno, 31 Dec).
// Up to RES_TEXT characters whole; a longer one stops at the end of a sentence if it can, else of a word, and brings
// full: all of it, for "Read more" (§10 resFold), so no text ends in the middle without a way on.
// (a function: the counters above are made before the constants further down exist, esc() too)
function resText(text, back){
  const RES_TEXT = 300, h = t => String(t || '').replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  let t = String(text || ''); const long = t.length > RES_TEXT;
  if (long) { t = cutText(t, RES_TEXT); if (!/[.!?] …$/.test(t)) t = t.slice(0, -2).replace(/\s+\S*$/, '') + '…'; }
  return { desc: (t ? '<p>' + h(t) + '</p>' : '') + '<p>' + back + '</p>', full: long ? text : undefined };
}
// Item charges (D&D Beyond parity, 30 Oct): a magic item with charges or uses in D&D Beyond (a wand, a staff, boots
// with a daily use) gets a counter like the automatic ones above, key i_<slug>, while it's in use: carried, and attuned
// when it needs it. D&D Beyond's maximum and used count are the start; they come back at dawn, here on a long rest:
// all of them, or the dice the item names (back: '1d6+4', compact's itemBack §1), rolled by the long rest (§18e).
// (their text, and an automatic action's: resText)
// itemCharges(inventory, taken keys) → the counters (a function, so the tests can call it)
function itemCharges(inv, taken){
  const used = new Set(taken), out = [];
  (inv || []).forEach(i => {
    // (potions and scrolls carry a single "use" in D&D Beyond: they're used up, not recharged, so no counter)
    const u = i && i.uses, max = u && +u.max; if (!max || max < 1 || max > 50 || (i.attune && !i.attuned) || /^(Potion|Scroll)$/.test(i.filter || '') || /^(Potion|Scroll|Spell Scroll)\b/.test(i.name || '')) return;
    const key = 'i_' + slug(i.name); if (used.has(key)) return; used.add(key);
    const text = String(i.text || i.desc || '').replace(/\s+/g, ' ').trim();   // (text is left out when desc starts with it, §1)
    // (back from the stored data, so only a dice text of the shape itemBack writes; anything else: all back)
    const back = typeof u.back === 'string' && /^\d{1,2}(d\d{1,2}([+-]\d{1,2})?)?$/.test(u.back) ? u.back : undefined;
    out.push({ key, name: i.name, emoji: '🪄', max, used: Math.min(max, +u.used || 0), auto: true, short: 0, pool: max > 10 || undefined, back,
      unit: [i.name, '{{plain:sheet.trackers.chargesUnit name='+i.name+'}}'], terms: [i.name], ddb: '{{plain:sheet.trackers.ddbItems name='+i.name+'}}',
      ...resText(text, back ? '{{sheet.trackers.backDawnSome dice='+back.replace(/([+-])/, ' $1 ')+'}}' : '{{sheet.trackers.backDawn}}') });
  });
  return out;
}
RES.push(...itemCharges(DATA.inventory, RES.map(r => r.key)));
// ── Spellcasting ───────────────────────────────────────────────────────────────────────────────────────────
// Slot totals come from the rules tables (D&D Beyond only stores what is used).
// 1 → "1st", 2 → "2nd", 11 → "11th"
const ORD = n => n+(['th','st','nd','rd'][(n%100>10 && n%100<14) ? 0 : n%10] || 'th');
// multiclass spellcaster table: slots per spell level, by caster level 0–20
const SLOT_TABLE = [[],[2],[3],[4,2],[4,3],[4,3,2],[4,3,3],[4,3,3,1],[4,3,3,2],[4,3,3,3,1],[4,3,3,3,2],[4,3,3,3,2,1],[4,3,3,3,2,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]];
// 1 = full caster, 2 = half caster (third casters are found by subclass below)
const CASTER = {Bard:1, Cleric:1, Druid:1, Sorcerer:1, Wizard:1, Paladin:2, Ranger:2, Artificer:2};
// Slot totals (multiclass table) and Pact Magic for a list of classes ({name, level, sub, ed}): {lv (caster level),
// slots, pact: {n, lvl} | null}. A function so the Grow tab (§11b) can ask the same rules about levels not reached yet.
function slotsFor(cls){
  const third = k => /Eldritch Knight|Arcane Trickster/.test(k.sub||'');
  const multi = cls.filter(k => CASTER[k.name] || third(k)).length > 1;
  // full casters count every level, half casters half (rounded up; on 2014 rules rounded down when multiclassed, and a
  // level-1 Paladin or Ranger has no spells yet; the Artificer always rounds up), third casters a third (rounded down
  // when multiclassed)
  const half = k => k.name === 'Artificer' ? Math.ceil(k.level/2) : k.ed === 2014 ? (multi ? Math.floor(k.level/2) : k.level < 2 ? 0 : Math.ceil(k.level/2)) : Math.ceil(k.level/2);
  const lv = cls.reduce((t,k) => t + (CASTER[k.name]===1 ? k.level : CASTER[k.name]===2 ? half(k) : third(k) ? (multi ? Math.floor(k.level/3) : Math.ceil(k.level/3)) : 0), 0);
  const wl = (cls.find(k => k.name==='Warlock') || {level:0}).level;
  return { lv, slots: SLOT_TABLE[Math.min(20, lv)] || [], pact: wl ? {n: wl >= 17 ? 4 : wl >= 11 ? 3 : wl >= 2 ? 2 : 1, lvl: Math.min(5, Math.ceil(wl/2))} : null };
}
// Casting numbers per class, slot totals and Pact Magic: {slots, pact: {n, lvl} | null, casters}
const SPELL = (() => {
  const s = slotsFor(DATA.classes);
  // casters: read from D each time (#392: an attuned +INT item left the Spells tab's attack and DC as at load)
  const casters = () => DATA.classes.filter(k => k.spellAbility).map(k => { const ab = ABIL[k.spellAbility-1], atk = D.pb + D.mod[ab]; return {cls:k.name, ab, atk, dc: 8 + atk}; });
  return { slots: s.slots, pact: s.pact, get casters(){ return casters(); } };
})();
// spell slots (sl1…sl9, long rest), Pact Magic slots (short rest) and limited free casts become resources too
SPELL.slots.forEach((n, i) => RES.push({ key:'sl'+(i+1), name: ORD(i+1)+'-level slots', label: ORD(i+1)+'-level slots', emoji:'🪄', spell:true, slotLevel:i+1, max:n,
  used: Math.min(n, (DATA.slotsUsed||[])[i]||0), short:0, unit:[ORD(i+1)+'-level slot', ORD(i+1)+'-level slots'], terms:[], ddb:'{{sheet.trackers.ddbSlots level='+ORD(i+1)+'}}' }));
if (SPELL.pact) RES.push({ key:'pact', name:'Pact Magic slots', emoji:'🪄', spell:true, slotLevel:SPELL.pact.lvl, max:SPELL.pact.n, chip: '{{sheet.trackers.pactLevelChip level='+ORD(SPELL.pact.lvl)+'}}',
  used: Math.min(SPELL.pact.n, (DATA.pactUsed||[])[SPELL.pact.lvl-1]||0), short:'all', unit:['Pact Magic slot','Pact Magic slots'], terms:['Pact Magic'], ddb:'{{sheet.trackers.ddbPact}}' });
(DATA.spells||[]).filter(sp => sp.lu).forEach(sp => { const key = 'sp_'+slug(sp.name);
  if (!RES.some(r => r.key === key)) RES.push({ key, name: sp.name+' (free cast)', emoji:'✨', spell:true, freeOf: sp.name, max: sp.lu.max, used: Math.min(sp.lu.max, sp.lu.used),
    short: sp.lu.reset===1 ? 'all' : 0, unit:['{{plain:sheet.trackers.freeCastOne name='+sp.name+'}}', '{{plain:sheet.trackers.freeCastMany name='+sp.name+'}}'], terms:[], ddb:'{{plain:sheet.trackers.ddbFreeCast name='+sp.name+'}}' }); });
// ── Lookups and helpers ────────────────────────────────────────────────────────────────────────────────────
// a spell on this sheet by name
const spellBy = n => (DATA.spells||[]).find(x => x.name === n);
// The magic item a spell comes from (sp.it, §1), as the sheet has it now (dropped or attuned here included), or null;
// and whether it's in use: carried, and attuned when it needs it (like its charges counter, itemCharges). A spell
// that isn't an item's: true. spellReady: a spell the sheet offers now (prepared; an item's own only while in use).
const spellItem = sp => sp && sp.it ? (DATA.inventory || []).find(i => i.defId === sp.it.d) || null : null;
const itemSpellOn = sp => !sp || !sp.it || (i => !!i && (i.qty || 0) > 0 && (!i.attune || i.attuned))(spellItem(sp));
const spellReady = x => !!x && !!x.prepared && (x.from !== 'item' || itemSpellOn(x));
// Rituals (#157, #158), per the casting class's rules edition. 2024 (SRD 5.2, "Ritual"): any prepared spell with the
// Ritual tag. 2014 (SRD 5.1): only classes with the Ritual Casting feature (Bard, Cleric, Druid, Wizard; Artificer),
// and a Warlock only with Pact of the Tome's Book of Ancient Secrets. A spell from a feat, species, item or background
// keeps its Ritual tag as D&D Beyond gives it (the Ritual Caster feat). bookRitual: a Wizard casts a Ritual-tag spell
// from the spellbook, prepared or not (both editions), so an unprepared one is still offered, as a ritual only.
const RITUAL_2014 = /^(Bard|Cleric|Druid|Wizard|Artificer)$/;
const spellClasses = x => [x.from].concat(x.alsoFrom || []).filter(f => (D.c.classes || []).some(k => k.name === f));
const canRitual = x => {
  if (!x || !x.ritual) return false;
  const cls = spellClasses(x); if (!cls.length) return true;
  return cls.some(f => D.edOf(f) !== 2014 || RITUAL_2014.test(f) || (f === 'Warlock' && (DATA.classOpts || []).some(n => /^Book of Ancient Secrets/.test(n))));
};
const bookRitual = x => !!x && !!x.ritual && !x.prepared && spellClasses(x).includes('Wizard');
// The casting numbers for one spell: its own ability (feats), its class's, or the best caster's.
// Returns {ab, atk, dc, mod}; falls back to Charisma when the sheet has no caster.
function spellStats(sp){
  const byCls = SPELL.casters.filter(c => c.cls === sp.from || (sp.alsoFrom||[]).includes(c.cls)).sort((a,b) => b.atk - a.atk)[0], best = SPELL.casters.slice().sort((a,b) => b.atk - a.atk)[0];
  const ab = sp.ab ? ABIL[sp.ab-1] : byCls ? byCls.ab : best ? best.ab : 'cha', atk = D.pb + D.mod[ab];
  return { ab, atk, dc: 8 + atk, mod: D.mod[ab] };
}
// a tracked resource by key
const resBy = k => RES.find(r => r.key === k);
// a tracked resource by key, else by its name (button effects in src/classes.js may name a D&D Beyond action), or
// by a function returning either (for a resource whose name D&D Beyond spells in more than one way)
const resFind = k => { if (typeof k === 'function') k = k(); return k ? resBy(k) || RES.find(r => r.name === k) || resBy(autoKey(k)) : undefined; };
// glossary term → resource key (a resource's terms, or its name)
const USE_RES = Object.fromEntries(RES.flatMap(r => (r.terms||[r.name]).map(t => [t, r.key])));
const shortBack = r => r.short === 'all' ? S[r.key] : Math.min(r.short||0, S[r.key]);   // uses a short rest gives back now
// singular or plural unit for a resource count
const resWord = (r, n) => n === 1 ? r.unit[0] : r.unit[1];
// Where a glossary term comes from on the character's own sheet, e.g. "Rogue 3" or "Halfling"; the glossary falls
// back to its hand-written category when nothing matches.
const FEATURE_SRC = {};
DATA.classes.forEach(c => c.features.forEach(f => { FEATURE_SRC[f.name] = c.name+' '+f.level; }));
DATA.race.traits.forEach(t => { FEATURE_SRC[t.name] = DATA.race.name; });
if (DATA.background) FEATURE_SRC[DATA.background.feat] = '{{plain:sheet.trackers.fromBackground name='+DATA.background.name+'}}';
(DATA.feats||[]).forEach(f => { FEATURE_SRC[f.name] = '{{plain:sheet.trackers.fromFeat}}'; });
// where a feature comes from on this sheet ("Rogue 3", "Halfling"), or null
const srcTag = term => FEATURE_SRC[term] || null;
// ── Theme and wording ──────────────────────────────────────────────────────────────────────────────────────
// Active theme (#themes): wording, dice sets, fonts. WORD falls back to plain English for keys a theme leaves out.
const THEME = THEMES[PACK.theme] || THEMES[Object.keys(THEMES)[0]];
// The web app's other looks (☰ → Theme, <html data-skin>) speak their own few words; no skin = the pack's theme.
const SKIN = document.documentElement.getAttribute('data-skin') || '';
// { <look>: words }: each look's words (src/looks/*.js), filled in by tools/build.js.
const SKIN_WORDS = /*__SKIN_WORDS__*/{};
// a skin's words replace the theme's; plain English fills any gaps
const WORD = Object.assign({ ok:'{{sheet.words.ok}}', log:'{{sheet.words.log}}', turn:'{{sheet.words.turn}}', clean:'{{sheet.words.clean}}',
  notesHint: n => '{{sheet.words.notesHint name='+n+'}}', critIcon:'✦' }, SKIN && SKIN_WORDS[SKIN] ? SKIN_WORDS[SKIN] : THEME.words);
// the character's first name and initials (for hints and the avatar)
// a D&D Beyond sheet with no name is "Unnamed character", the same words as the home list (#224, break-it N1)
const UNNAMED = typeof DATA.name !== 'string' || !DATA.name.trim();
if (UNNAMED) DATA.name = '{{sheet.header.unnamed}}';
const FIRST_NAME = UNNAMED ? DATA.name : DATA.name.split(/\s+/)[0];
// each a whole character as the eye sees it (an emoji, an accented letter), never half of one (#455, break-it N1);
// a word's first letter, digit or emoji, skipping symbols (#224: "ˋ<img…" gave "<S"); none, or no name: '' (the plain crest)
const INITIALS = UNNAMED ? '' : (() => { let seg; try { seg = new Intl.Segmenter(); } catch (_) {}
  const first = w => (seg ? [...seg.segment(w)].map(x => x.segment) : Array.from(w)).find(g => /^(?!\p{Lm})[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(g)) || '';
  return DATA.name.split(/\s+/).map(first).filter(Boolean).slice(0,2).map(g=>g.toUpperCase()).join(''); })();
// ── Keyboard and screen-reader helpers (accessibility check, 3 Nov 2026) ─────────────────────────────────────
// A redraw replaces the control that had focus, and focus falls back to the page itself: a keyboard or screen-reader
// player loses their place. ctlKey() names a control by what it is (id, or its data-act / data-term / data-d …), not
// by the node; refocus() puts focus on the control with that name after the redraw, unless something else has focus.
const ctlKey = el => { if (!el || el === document.body || !el.tagName) return '';
  if (el.id) return '#' + CSS.escape(el.id);
  // (the roll buttons too, so a closed roll card sends focus back to the attack, save or skill that opened it, §4)
  const a = ['act', 'term', 'd', 'c', 'k', 'hit', 'combo', 'check', 'save', 'tool', 'skill'].filter(k => el.dataset && el.dataset[k] != null).map(k => '[data-' + k + '="' + CSS.escape(el.dataset[k]) + '"]').join('');
  return a ? el.tagName.toLowerCase() + a : ''; };
const refocus = (key, scope) => { const a = document.activeElement; if (!key || (a && a !== document.body && a.isConnected)) return;
  const n = [...(scope || document).querySelectorAll(key)].find(x => !x.disabled && x.offsetParent !== null); if (n) n.focus({ preventScroll: true }); };
// One polite live region for the whole sheet: what an animation shows (a condition on or off) is also said to screen
// readers, and still said when the OS asks for reduced motion (the animation then doesn't play).
const say = t => { let r = document.getElementById('srsay');
  if (!r) { r = document.createElement('div'); r.id = 'srsay'; r.setAttribute('role', 'status'); r.setAttribute('aria-live', 'polite');
    r.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap'; document.body.appendChild(r); }
  r.textContent = ''; setTimeout(() => { r.textContent = String(t || ''); }, 60); };   // cleared first, so the same words twice are said twice
// HTML-escape anything that came from data
const esc = s => String(s==null?'':s).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));   // safe in text and in quoted attributes
// ddbImg: a picture link from the data (the portrait, companions §12c) when it is https on dndbeyond.com or one of its
// subdomains, else ''. So the privacy page's promise holds: the only outside site a browser fetches pictures from is
// D&D Beyond.
const ddbImg = s => { try { const u = new URL(String(s || '')); return u.protocol === 'https:' && /(^|\.)dndbeyond\.com$/i.test(u.hostname) ? u.href : ''; } catch(_) { return ''; } };
// The picture for the crest (§13): the player's own one when there is one (window.SHEET.portrait, #83: fetched from
// our own server by web/sheet-boot.js and kept as a data: address; §18c), else the D&D Beyond portrait, checked by ddbImg. A picture that fails to load shows the initials too (bindCrest, §13).
const AVATAR = window.SHEET.portrait ? String(window.SHEET.portrait) : DATA.avatar ? ddbImg(DATA.avatar) : '';
// the theme's confirm tick gets a gentle pulse (same rhythm as the next-step arrows); WORD.ok is HTML from here on.
// A no-break space before it: the ✓ never drops onto a line of its own ("Aye / ✓" in the HP drawer on a phone).
WORD.ok = esc(WORD.ok).replace(/\s*(✓|✔)\s*$/, '&nbsp;<span class="okmk" aria-hidden="true">$1</span>');
// +n / −n
const sgn = D.sgn;
// first element matching a selector
const $ = s => document.querySelector(s);
// localStorage as JSON; never throws (private mode, full storage): get returns null, set returns false when it
// couldn't save (true when it did), so the tracker can tell a full device (§3 save)
const ls = {
  get(k){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; }catch(e){ return null; } },
  set(k,v){ try{ localStorage.setItem(k, JSON.stringify(v)); return true; }catch(e){ return false; } },
  setRaw(k,raw){ try{ localStorage.setItem(k, raw); return true; }catch(e){ return false; } },
  del(k){ try{ localStorage.removeItem(k); }catch(e){ /* storage blocked: nothing to remove */ } }
};
// ── Wild Magic tables: the owner's device only ─────────────────────────────────────────────────────────────
// The surge-table rows from the owner's own D&D Beyond sheet (surgeTablesOf, §1) are kept in this device's storage
// under SURGE_KEY, never in DATA (DATA reaches party, public and copied sheets; the table is the publisher's text).
// Written when the owner syncs (§21, on both sheets) and when the web app first compacts D&D Beyond's answer here;
// read by the surge cards (§8c). Only your own sheet has the key: a shared sheet or a copy (STORE_SFX) never reads or
// writes it, so they show "look it up". A new device of the owner needs one Sync. Stored even when nothing was found
// ({sorc: null, barb: null}), so the card knows a sync happened.
const SURGE_KEY = PACK.id+'-surge-'+DATA.id;
const surgeMine = () => !STORE_SFX;
// full: D&D Beyond's character JSON, just read for this character
function surgeKeep(full){
  if (!surgeMine()) return;
  try { const d = full && (full.data || full); if (!d || d.id !== DATA.id) return; ls.set(SURGE_KEY, Object.assign(surgeTablesOf(full), { at: Date.now() })); } catch (_) { /* never in the way of a sync */ }
}
// this device's stored tables, checked again (surgeClean): {sorc, barb, at} or null (none stored, or not your sheet)
function surgeStored(){
  if (!surgeMine()) return null;
  const x = ls.get(SURGE_KEY); if (!x || typeof x !== 'object') return null;
  return { sorc: surgeClean(x.sorc, SURGE_DIE.sorc), barb: surgeClean(x.barb, SURGE_DIE.barb), at: +x.at || 0 };
}
if (DATA_RAW) surgeKeep(DATA_IN);   // the web app's first open of your own sheet: D&D Beyond's answer is right here
