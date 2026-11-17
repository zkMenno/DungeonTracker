/* ============================================================================
   §21 SYNC — D&D Beyond → this sheet, and this sheet's changes → D&D Beyond (start-up is in §99)
   Web app (window.SHEET set): ☰ → Sync opens one window (syncWindow); the server fetches D&D Beyond.
   claude.ai: ⬇️ Pull reads D&D Beyond in the Claude app's browser and republishes this page (buildDoc), or fires a
   cloud scheduled task when there's no app browser; ⬆️ Push fires a scheduled task that types the changes in.
   Defines: textOf, extractJson, prefixHtml, buildDoc, REMOTE, changeListHtml, syncBusy, remoteMsg, syncWhen,
   syncTableHtml, syncFx, syncWindow, syncRun, syncCompact, pull, pullAsk, pullHere, push, the update nudge: syncSummary,
   syncDiff, syncRemember, syncChangedCard, syncCard, syncCheck, and choosing what a sync brings in: SYNC_GROUPS,
   syncStored, syncRows, syncPart, syncMerge, syncPickBox, syncChoose, syncPartApply (called in §99). Uses
   changes/changesText (§10), compact (§01), GEAR / DDB_INV / keepGear / gearView / mergeAdded (§02), canon / freshState /
   CONDS / COINS / save / hdlKey / tick (§3), confirmBox (§17), setMsg (§15), HOST, ls, PACK, DATA, THEME (§02).
   Order: the code that runs at load (wrapping three paint functions, render(), bootStore(), the MutationObserver and
   the update nudge) is in §99, the last file, so every section has run before the sheet is drawn.
   ============================================================================ */
// compact() for the owner's sync, which also keeps this sheet's Wild Magic surge table on this device only (surgeKeep,
// §2: never in the synced data, which other people may be served)
const syncCompact = full => { surgeKeep(full); return compact(full); };

// ── Reading D&D Beyond in the Claude app's browser ─────────────────────────────────────────────────────────
// The text of an MCP tool result: its text blocks joined, or else its payload (as is when it's a string, else JSON).
function textOf(res){
  const t = (res && res.content || []).filter(b=>b.type==='text').map(b=>b.text).join('\n');
  if (t) return t;
  return typeof (res && res.payload) === 'string' ? res.payload : JSON.stringify(res && res.payload || '');
}
// Pull the first {"id"…} JSON object out of page text by matching braces (strings and escapes aware), then parse it.
// null when there is none or it never closes (text cut short); throws if the object itself isn't valid JSON.
function extractJson(text){
  const i = text.indexOf('{"id"'); if (i < 0) return null;
  let depth = 0, inStr = false, escp = false;
  for (let k = i; k < text.length; k++){
    const ch = text[k];
    if (inStr){ if (escp) escp = false; else if (ch === '\\') escp = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}') { depth--; if (depth === 0) return JSON.parse(text.slice(i, k+1)); }
  }
  return null;
}
// ── Rebuilding the claude.ai page ──────────────────────────────────────────────────────────────────────────
// The head bits the sync writes before the parts: the title from the character, the viewport hint, the theme's fonts.
function prefixHtml(){
  return '<title>'+esc(DATA.name)+'</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
    + (THEME.fonts ? '<link href="'+THEME.fonts+'" rel="stylesheet">\n' : '');
}
// Rebuild this whole page as an HTML string with fresh character data, copying every other part from the page as it
// is now. The page is a fixed list of parts (see the file map in §00, the same layout tools/build.js writes); every
// <style>/<script> part must be listed here or a sync will drop it. "<" in JSON is escaped so it can't end the script.
function buildDoc(data){
  const reset = (document.head.querySelector('style')||{}).textContent || '';
  const json = JSON.stringify(data).replace(/</g,'\\u003c');
  const part = id => document.getElementById(id).textContent;
  return '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+reset+'</style></head><body>\n'
    + prefixHtml()
    + '<style id="theme-css">'+part('theme-css')+'</style>\n<style id="css">'+part('css')+'</style>\n<div id="app"></div>\n'
    + '<script id="'+PACK.id+'-data" type="application/json">'+json+'<\/script>\n'
    + (document.getElementById('items-data') ? '<script id="items-data" type="application/json">'+part('items-data').replace(/</g,'\\u003c')+'<\/script>\n' : '')
    + ['themes','classes','pack','main'].map(id => '<script id="'+id+'">'+part(id)+'<\/script>').join('\n')
    + '\n</body></html>';
}
// ── Sync helpers ───────────────────────────────────────────────────────────────────────────────────────────
let syncing = false;   // a pull or push is running: further taps are ignored
const REMOTE = 'Claude Code Remote';   // claude.ai connector that fires the pack's scheduled tasks
// The change list (from changes()) as a confirm-dialog body, with an optional note under it (HTML).
function changeListHtml(c, note){
  return '<ul class="chlist">'+c.map(x=>'<li>'+esc(x.t)+'<span class="chw">'+esc(x.where)+'</span></li>').join('')+'</ul>'+(note?'<p>'+note+'</p>':'');
}
// Busy state for the ☰ menu's Pull and Push buttons: both disabled while a sync runs (Push also when there's nothing
// to push), and the running one (label 'pull' or 'push') reads "Working…".
function syncBusy(on, label){
  ['#pullbtn','#pushbtn'].forEach(id => { const b = $(id); if (b) b.disabled = on || (id==='#pushbtn' && !changes().length); });
  const b = $(label==='push' ? '#pushbtn' : '#pullbtn'), t = b && b.querySelector('b[data-label]'); if (t) t.innerHTML = on ? '{{menu.sync.working}}' : t.dataset.label;
}
// The message for a failed scheduled-task start, by error code. what = 'Pull' or 'Push'.
function remoteMsg(code, what){
  return ({
    server_not_connected: '{{menu.sync.needsTheClaudeCode what='+what+'}}',
    needs_reauth: '{{menu.sync.reconnectClaudeCodeRemote}}',
    not_in_manifest: '{{menu.sync.youTurnedOffScheduled}}',
    approval_required: '{{menu.sync.needsYourOkTo what='+what+'}}',
    not_granted: '{{menu.sync.isnTAvailableIn what='+what+'}}', capability_disabled: '{{menu.sync.isnTAvailableIn what='+what+'}}',
    tool_error: (what==='Push' ? '{{menu.sync.taskPush}}' : '{{menu.sync.taskPull}}'),
    server_unavailable: '{{menu.sync.couldnTReachClaude}}'
  })[code] || ('{{menu.sync.failed what='+what+'}}'+(code?' ('+esc(code)+')':'')+'. Try again in a moment.');
}

// ── Web app: the Sync with D&D Beyond window ───────────────────────────────────────────────────────────────
// One window from the ☰ menu. Part 1 lists what differs between this sheet and D&D Beyond (Dungeon Tracker can't
// write there, so the player changes it on D&D Beyond); part 2 fetches D&D Beyond's version into this sheet, after a
// second "replace these values?" when something would be lost. A ✓ moment, then the page reloads.
// When the character data was last synced, as "23 Oct 2026, 14:05".
const syncWhen = (t = DATA.syncedAt) => new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
// Part 1's table: one row per difference, with this sheet's value next to D&D Beyond's.
// live: the D&D Beyond column comes from a fresh reading (changes(L)): "D&D Beyond now"; else it's the last sync's copy
function syncTableHtml(c, live){
  return '<div class="synctabw"><table class="synctab"><thead><tr><th>{{menu.sync.what}}</th><th>{{menu.sync.thisSheet}}</th><th>'+(live ? '{{menu.sync.dndBeyondNow}}' : '{{menu.sync.dndBeyondAtSync}}')+'</th></tr></thead><tbody>'
    + c.map(x => '<tr><td><b>'+esc(x.what || x.t)+'</b><span class="chw">'+esc(x.where)+'</span></td><td class="sv here">'+esc(x.here)+'</td><td class="sv">'+esc(x.ddb)+'</td></tr>').join('')
    + '</tbody></table></div>';
}
// The full-screen sync moment. state 'busy' (a spinning die), 'done' (✓, then the page reloads) or 'off' (remove).
// Pass the element back in to update it; returns it (null after 'off').
function syncFx(state, el){
  if (state === 'off') { if (el) el.remove(); return null; }
  if (!el) { el = document.createElement('div'); el.className = 'syncfx'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.classList.toggle('done', state === 'done');
  el.innerHTML = state === 'done'
    ? '<div class="sfxbox"><span class="sfxok" aria-hidden="true">✓</span><b>{{menu.sync.syncedWithDndBeyond}}</b><span>{{menu.sync.loadingSFreshSheet name='+esc(FIRST_NAME)+'}}</span></div>'
    : '<div class="sfxbox"><span class="sfxspin" aria-hidden="true">🎲</span><b>{{menu.sync.readingDndBeyond}}</b></div>';
  return el;
}
// D&D Beyond as it is now, from a reading of its character JSON (raw): what changes(L) (§10) compares this sheet with.
// The numbers come the way the page's own come from the stored copy (compact, derive, the class modules, itemCharges),
// so a value matches exactly when D&D Beyond already has it. A counter it can't place keeps the last sync's value.
// null when the reading isn't this character or can't be read. Kept in LIVE (§10) for the Notes change list.
function syncLive(raw){
  try {
    if (!raw || !raw.data || raw.data.id !== DATA.id) return null;
    const b = compact(raw), d = derive(b);
    const mods = Object.fromEntries(activeModules(b).flatMap(m => m.resources ? m.resources(d) || [] : []).filter(Boolean).map(r => [r.key, r.used || 0]));
    const items = Object.fromEntries(itemCharges(b.inventory, []).map(r => [r.key, r.used || 0]));
    const acts = Object.fromEntries((b.actions || []).map(a => [a.name, a.used || 0]));
    const spell = n => (b.spells || []).find(x => x.name === n && x.lu);
    return { at: Date.now(), hp: d.hpCur, temp: +(b.hp || {}).temp || 0, insp: !!b.inspiration,
      coins: Object.fromEntries(COINS.map(([k]) => [k, (b.currency || {})[k] || 0])),
      hd: Object.fromEntries(d.hitDice.map(h => [h.cls, h.used || 0])),
      used: r => r.key in mods ? mods[r.key] : r.slotLevel && /^sl\d/.test(r.key) ? (b.slotsUsed || [])[r.slotLevel - 1] || 0
        : r.key === 'pact' ? (b.pactUsed || [])[r.slotLevel - 1] || 0 : r.key in items ? items[r.key]
        : r.freeOf ? (spell(r.freeOf) ? spell(r.freeOf).lu.used || 0 : undefined) : r.name in acts ? acts[r.name] : undefined,
      inv: id => (b.inventory || []).find(i => String(i.id) === String(id)) || null,
      qty: n => { const k = itemKey(n); return (b.inventory || []).filter(i => itemKey(i.name) === k).reduce((a, i) => a + (i.qty || 0), 0); } };
  } catch (_) { return null; }
}
// Open the Sync window (closing the ☰ menu). D&D Beyond is read first (a spinning die), so the table shows what it
// has now, not the last sync's copy (Menno, 12 Nov); that same reading is what Sync now brings in, if it's under two
// minutes old. Can't read it (offline, busy, an error): the last sync's copy, said so. Get D&D Beyond's version → pick what to bring in (syncChoose: every
// difference ticked; with all of them, a "replace these values?" first when values here would be lost) →
// window.SHEET.pull saves the new characters.data on the server → ✓ and reload. A failure shows the message in a dialog.
async function syncWindow(){
  if (syncing || !window.SHEET) return;
  if (menuOpen) { menuOpen = false; paintMenu(); }
  let raw = null, L = null, at = 0;
  if (window.SHEET.read && navigator.onLine) {
    syncing = true; let fx = syncFx('busy');
    try { raw = await window.SHEET.read(); L = syncLive(raw); at = Date.now(); } catch (_) { raw = null; }
    syncFx('off', fx); syncing = false;
    if (L) { LIVE = L; paintChanges(); } else raw = null;
  }
  const c = changes(L || undefined), n = c.length, vals = n===1 ? '{{menu.sync.valuesOne n='+n+'}}' : '{{menu.sync.valuesMany n='+n+'}}';
  const body = '<p class="small muted synclast">{{menu.sync.lastSynced when='+esc(syncWhen())+'}}'
      + (DATA.partAt && DATA.partAt > DATA.syncedAt ? ' {{menu.sync.partlyOn when='+esc(syncWhen(DATA.partAt))+'}}' : '') + '</p>'
    + '<section class="syncpart"><h4 class="synch"><span class="syncno">1</span>{{menu.sync.syncTheValuesIn}}</h4>'
    + (window.SHEET.read && !L ? '<p class="small muted">{{menu.sync.couldNotCheck}}</p>' : '')
    + (n ? '<p>{{menu.sync.dungeonTrackerCanOnly}}</p>' + syncTableHtml(c, !!L)
         : '<p class="syncok">{{menu.sync.thisSheetAndDnd}}</p>') + '</section>'
    + '<section class="syncpart"><h4 class="synch"><span class="syncno">2</span>{{menu.sync.syncTheValuesOf}}</h4>'
    + '<p>{{menu.sync.getYourCharacterS}}'+(n ? '{{menu.sync.andDndBeyondS values='+vals+'}}' : '.')+' {{menu.sync.youPick}}</p></section>'
    + '<p class="small muted synchelp">{{menu.sync.helpLink}}</p>';   // the Help page's Sync section (the web app has one)
  if (!await confirmBox('{{menu.sync.syncWithDndBeyond}}', '<div class="syncwin">'+body+'</div>', '{{menu.sync.getDndBeyondS}}', false, null, '{{menu.sync.back}}')) { if (!menuOpen && typeof toggleMenu === 'function') toggleMenu(); return; }   // Back: to the ☰ menu it came from
  return syncRun(raw && Date.now() - at < 120000 ? raw : null);
}
// The web app's sync from D&D Beyond's answer raw (null: read it now): pick what to bring in, save, ✓ and reload.
// Shared by the Sync window and the update nudge's Sync button. Cancel in the pick window changes nothing.
async function syncRun(raw){
  if (syncing || !window.SHEET) return; syncing = true;
  let fx = syncFx('busy');
  const fail = async e => { syncing = false; fx = syncFx('off', fx); ss2.set(syncKey('before'), null);
    await confirmBox('{{menu.sync.couldnTSync}}', esc((e && e.message) || '{{plain:menu.sync.dndBeyondDidnT}}').replace(/&amp;amp;/g,'&amp;'), WORD.ok, false, null, '{{menu.sync.close}}'); };
  let pick;
  try {
    // a sheet that can't read D&D Beyond (the try-out sheet, a copy): its own pull says why ("This is a sample character…")
    if (!raw && !window.SHEET.read && !window.SHEET.peek) { await window.SHEET.pull(syncCompact); throw new Error('{{plain:menu.sync.dndBeyondDidnT}}'); }
    if (!raw) raw = await (window.SHEET.read || window.SHEET.peek)();
    // a subclass's always-prepared spells, read separately (web/sheet-boot.js withExtras; done once, never fails):
    // the update nudge's reading (peek) comes without them
    if (window.SHEET.extras) raw = await window.SHEET.extras(raw);
    if (!raw || !raw.data || raw.data.id !== DATA.id) throw new Error('{{plain:menu.sync.dndBeyondDidnT}}');
    fx = syncFx('off', fx);
    pick = await syncChoose(raw);
  } catch (e) { return fail(e); }
  if (!pick) { syncing = false; return; }
  fx = syncFx('busy'); syncRemember(pick);   // the "what changed" card after the reload
  try {
    // (some parts: the server copy must still be this page's, else the save is refused, web/sheet-boot.js)
    await window.SHEET.pull(pick.all ? syncCompact : r => syncMerge(r, pick), raw, !pick.all);
    // (in its own try: the server already has the new character, so a hiccup here is no failed sync; review, 17 Nov)
    if (pick.all) try { syncGearClear(raw); } catch (_) { /* the marks stay, as before this fix */ }
    fx = syncFx('done', fx); setTimeout(() => location.reload(), reduceMotion() ? 600 : 1400);
  } catch (e) { return fail(e); }
}

// ── Choosing what a sync brings in (Menno, 3 Nov: "only import this item and not the rest of my character") ──
// Once D&D Beyond's version is read, the differences between it and the stored character (both compact, §1) are
// listed with a tick box each (syncPickBox, all ticked): every inventory entry that differs on its own line (by its
// D&D Beyond inventory id: new, removed, quantity, equipped…), and the rest as one line per group (SYNC_GROUPS).
// All ticked is a full sync, as before: a new syncedAt, so the tracker starts over. Some ticked: the new stored
// character is the old one with only those parts taken from D&D Beyond (syncPart), saved the same way. It keeps
// syncedAt and ddbModified, so the tracker carries on, and the update nudge and the next Sync window still show what
// was left out (D&D Beyond is still different there; when only Usage was left out the nudge takes D&D Beyond's time and
// rests, #95): nothing is lost. DATA.partAt marks such a sync. What came in
// follows D&D Beyond in the tracker too (syncPartApply, after the reload): a picked item's drop, unequip, uses and
// charges clear, Coins brings D&D Beyond's purse, and so on; everything else in the tracker stays as it was.
// Fields that are about the sync itself, never a difference of their own (inventory is compared item by item).
const SYNC_META = ['v', 'vFrom', 'syncedAt', 'ddbModified', 'partAt', 'id', 'inventory'];
// The groups besides items: k (key), t (its line in the window), f (DATA fields). Two fields are split: classes
// (each class's features go with 'feats', the rest, levels, subclasses and hit dice, with 'level') and mods (an item's
// own modifiers, src 'item' for a definition either version lists, go with that item; the rest are 'profs'). Fields
// no group names (a later compact() may add some) go with 'details'.
// inc: what else the line brings, said under it, so nothing comes in unexpectedly (independent review, 4 Nov). (Spells
// and actions an item grants live in D&D Beyond's lists without the item's inventory id in DATA, so they come with
// Spells / Features, not with the item.)
const SYNC_GROUPS = [
  { k: 'level', s: 'skills', t: '{{plain:menu.sync.gLevel}}', n: '{{plain:menu.sync.sLevel}}', f: ['classes', 'hp', 'xp'], inc: '{{plain:menu.sync.incLevel}}' },
  { k: 'abil', s: 'skills', t: '{{plain:menu.sync.gAbil}}', n: '{{plain:menu.sync.sAbil}}', f: ['stats', 'bonusStats', 'overrideStats'], inc: '{{plain:menu.sync.incAbil}}' },
  { k: 'spells', s: 'skills', t: '{{plain:menu.sync.gSpells}}', n: '{{plain:menu.sync.sSpells}}', f: ['spells'], inc: '{{plain:menu.sync.incSpells}}' },
  { k: 'feats', s: 'skills', t: '{{plain:menu.sync.gFeats}}', n: '{{plain:menu.sync.sFeats}}', f: ['feats', 'actions', 'customActions', 'race', 'background', 'classOpts', 'maneuvers', 'masteryOpts'], inc: '{{plain:menu.sync.incFeats}}' },
  { k: 'profs', s: 'skills', t: '{{plain:menu.sync.gProfs}}', n: '{{plain:menu.sync.sProfs}}', f: ['mods', 'customTools'], inc: '{{plain:menu.sync.incProfs}}' },
  { k: 'pets', s: 'skills', t: '{{plain:menu.sync.gPets}}', n: '{{plain:menu.sync.sPets}}', f: ['creatures'] },
  { k: 'details', s: 'skills', t: '{{plain:menu.sync.gDetails}}', n: '{{plain:menu.sync.sDetails}}', f: ['name', 'url', 'avatar', 'gender', 'age', 'hair', 'campaign'], inc: '{{plain:menu.sync.incDetails}}' },
  { k: 'slots', s: 'usage', t: '{{plain:menu.sync.gSlots}}', n: '{{plain:menu.sync.sSlots}}', f: ['slotsUsed', 'pactUsed'] },
  { k: 'coins', s: 'usage', t: '{{plain:menu.sync.gCoins}}', n: '{{plain:menu.sync.sCoins}}', f: ['currency'] },
  { k: 'conds', s: 'usage', t: '{{plain:menu.sync.gConds}}', n: '{{plain:menu.sync.sConds}}', f: ['conditions', 'exhaustion', 'inspiration'] }
];
// #95 (Menno, 12 Nov: "players sync less back and forth"): the window shows three sections, each with one switch,
// folded shut with a one-line summary. Skills (the groups above with s 'skills'), Items (an item row that adds,
// removes, equips, attunes, renames or moves something) and Usage: what is used up at the table, so it changes every
// session. Usage is off by default (Menno, 12 Nov), so a sync never overwrites what was played here unless the player
// asks. Besides the groups above with s 'usage', it holds two rows that aren't whole fields (SYNC_USAGE): 'hp' (the
// damage taken and temporary HP inside DATA.hp; the rest of DATA.hp, the HP max, goes with 'level') and 'uses' (every
// 'used' count: hit dice on a class, an action's or feature's uses, a spell's free casts, never an item's), and an item
// row where only the quantity or charges changed (arrows shot, a wand's charges). The other groups' comparisons leave
// those counts out (syncView: noUse), so using Second Wind on D&D Beyond is a Usage difference, not a new feature.
const SYNC_USAGE = [
  { k: 'hp', s: 'usage', t: '{{plain:menu.sync.gHp}}', n: '{{plain:menu.sync.sHp}}' },
  { k: 'uses', s: 'usage', t: '{{plain:menu.sync.gUses}}', n: '{{plain:menu.sync.sUses}}' }
];
const SYNC_SECTIONS = [
  { s: 'skills', t: '{{plain:menu.sync.secSkills}}', on: true },
  { s: 'items', t: '{{plain:menu.sync.secItems}}', on: true },
  { s: 'usage', t: '{{plain:menu.sync.secUsage}}', on: false }
];
// a copy of x without its 'used' counts (any depth) and without the damage taken and temporary HP in an hp object
function noUse(x){
  if (Array.isArray(x)) return x.map(noUse);
  if (!x || typeof x !== 'object') return x;
  const o = {}; Object.keys(x).forEach(k => { if (k === 'used' && typeof x[k] === 'number') return; o[k] = noUse(x[k]); });
  return o;
}
const hpNoUse = h => h && typeof h === 'object' ? Object.assign({}, h, { removed: undefined, temp: undefined }) : h;
// The 'uses' counts of character d by a stable key: {key: [name, used]}. Classes by name (hit dice), actions by
// name, spells' free casts by name and source; a second one of the same name gets #2, and so on.
function syncUses(d){
  const out = {}, seen = {}, put = (k, name, used) => { seen[k] = (seen[k] || 0) + 1; out[k + (seen[k] > 1 ? '#' + seen[k] : '')] = [name, +used || 0]; };
  (d.classes || []).forEach(c => { if (c && c.name != null) put('c|' + c.name, c.name, c.used); });
  (d.actions || []).forEach(a => { if (a && a.name != null && a.max != null) put('a|' + a.name, a.name, a.used); });   // (by name, like the tracker's counters)
  (d.spells || []).forEach(sp => { if (sp && sp.lu && sp.name != null) put('s|' + sp.name + '|' + (sp.from || ''), sp.name, sp.lu.used); });
  return out;
}
// sets the 'uses' counts of out (in place) to those of src, for each one src has too (by syncUses' keys)
function syncUsesFrom(out, src){
  const want = syncUses(src), seen = {}, key = k => { seen[k] = (seen[k] || 0) + 1; return k + (seen[k] > 1 ? '#' + seen[k] : ''); };
  (out.classes || []).forEach(c => { if (!c || c.name == null) return; const w = want[key('c|' + c.name)]; if (w) c.used = w[1]; });
  (out.actions || []).forEach(a => { if (!a || a.name == null || a.max == null) return; const w = want[key('a|' + a.name)]; if (w) a.used = w[1]; });
  (out.spells || []).forEach(sp => { if (!sp || !sp.lu || sp.name == null) return; const w = want[key('s|' + sp.name + '|' + (sp.from || ''))]; if (w) sp.lu = Object.assign({}, sp.lu, { used: w[1] }); });
  return out;
}
// an inventory entry without its quantity and charges used (two that are the same this way differ only in Usage)
const syncUseFree = i => Object.assign({}, i, { qty: 0, uses: noUse(i.uses) });
// the fields of group k, for characters a and b (details: also every field no group names)
const syncFields = (k, a, b) => k !== 'details' ? SYNC_GROUPS.find(g => g.k === k).f
  : [...new Set(SYNC_GROUPS.find(g => g.k === 'details').f.concat(Object.keys(a), Object.keys(b)))].filter(f => !SYNC_META.includes(f) && !SYNC_GROUPS.some(g => g.k !== 'details' && g.f.includes(f)));
// The stored character as the server has it: DATA with D&D Beyond's own items (no gear layer, no items added here;
// the same shape web/sheet-boot.js stores), as a copy. Its format version is the one it was stored in (vFrom, §2), so
// a sync of some parts never marks an older sheet as the newest format: the menu's "sync for new details" hint stays
// until a full sync (independent review, 4 Nov).
const syncStored = () => { const s = JSON.parse(JSON.stringify(Object.assign({}, DATA, { inventory: DDB_INV.filter(i => !i.added) })));
  if (s.vFrom) s.v = s.vFrom; delete s.vFrom; return s; };
// item definition ids either character lists (their modifiers are the items' own)
const syncDefs = (a, b) => new Set((a.inventory || []).concat(b.inventory || []).map(i => i.defId));
// group k of character d as comparable text (empty values left out, so an older stored format with a missing list
// doesn't count as a difference)
function syncView(k, d, other, defs){
  const o = {}, empty = v => v == null || v === false || (Array.isArray(v) ? !v.length : typeof v === 'object' && !Object.keys(v).length);
  syncFields(k, d, other).forEach(f => { if (!empty(d[f])) o[f] = d[f]; });
  // (next: the Grow tab's look-ahead, §11b, follows the levels; an older sheet without it isn't a difference)
  if (k === 'level' && d.classes) o.classes = d.classes.map(c => Object.assign({}, c, { features: undefined, next: undefined }));
  if (k === 'level' && o.hp) o.hp = hpNoUse(o.hp);
  if (k === 'feats') o.cf = (d.classes || []).map(c => [c.name, c.features || []]);
  if (k === 'profs') o.mods = (d.mods || []).filter(m => !(m.src === 'item' && defs.has(m.comp)));
  return canon(k === 'level' || k === 'feats' || k === 'spells' ? noUse(o) : o);   // (their used counts are Usage: 'uses')
}
// one item's line: what changed between o (stored) and n (D&D Beyond), either may be missing
function syncItemLine(o, n){
  if (!o) return '{{plain:menu.sync.iNew}}' + ((n.qty || 1) > 1 ? ' (×' + n.qty + ')' : '');
  if (!n) return '{{plain:menu.sync.iGone}}';
  const out = [], u = x => (x.uses && +x.uses.used) || 0;
  if (o.name !== n.name) out.push(o.name + ' → ' + n.name);
  if ((o.qty || 0) !== (n.qty || 0)) out.push('{{plain:menu.sync.iQty}} ' + (o.qty || 0) + ' → ' + (n.qty || 0));
  if (!!o.equipped !== !!n.equipped) out.push(n.equipped ? '{{plain:menu.sync.iEquipped}}' : '{{plain:menu.sync.iUnequipped}}');
  if (!!o.attuned !== !!n.attuned) out.push(n.attuned ? '{{plain:menu.sync.iAttuned}}' : '{{plain:menu.sync.iUnattuned}}');
  if (u(o) !== u(n)) out.push('{{plain:menu.sync.iCharges}} ' + u(o) + ' → ' + u(n));
  if ((o.cont || null) !== (n.cont || null) || !!o.inPack !== !!n.inPack) out.push('{{plain:menu.sync.iMoved}}');
  return out.length ? out.join(', ') : '{{plain:menu.sync.iDetails}}';
}
// an item's line for marks made here (g: its GEAR record, n: D&D Beyond's entry): '' when none changes anything
function syncGearLine(g, n){
  const out = [];
  if (+g.lost > 0) out.push('{{plain:menu.sync.iLostHere n='+(+g.lost)+'}}');
  if ('eq' in g && !!g.eq !== !!n.equipped) out.push(g.eq ? '{{plain:menu.sync.iEqHere}}' : '{{plain:menu.sync.iUneqHere}}');
  if ('at' in g && n.attune && !!g.at !== !!n.attuned) out.push(g.at ? '{{plain:menu.sync.iAttHere}}' : '{{plain:menu.sync.iUnattHere}}');
  return out.join(', ');
}
// a group's line: what changed in group k between a (stored) and b (D&D Beyond); da / db their derive() (or null);
// played: HP or hit dice were played here (then the level line says picking it starts them over)
function syncGroupLine(k, a, b, da, db, played){
  const out = [], names = l => (l || []).map(x => x && x.name).filter(Boolean);
  const list = (x, y) => { const add = [...new Set(y.filter(v => !x.includes(v)))], del = [...new Set(x.filter(v => !y.includes(v)))];
    if (add.length) out.push('{{plain:menu.sync.gNew}}: ' + add.join(', ')); if (del.length) out.push('{{plain:menu.sync.gGone}}: ' + del.join(', ')); };
  const num = (label, x, y, unit) => { if (x !== y && x != null && y != null) out.push(label + ' ' + x + (unit || '') + ' → ' + y + (unit || '')); };
  const feats = d => names(d.feats).concat(names(d.actions), names(d.customActions), (d.classes || []).flatMap(c => names(c.features)), names((d.race || {}).traits));
  const profs = x => x.profs.armor.concat(x.profs.weapons, x.profs.tools, x.profs.langs, x.skills.filter(s => s.prof).map(s => s.name + (s.exp ? ' (expertise)' : '')));
  try {
    if (k === 'level' && da && db) { if (da.totalLevel !== db.totalLevel || da.line !== db.line) out.push('{{plain:menu.sync.dLevel}} ' + da.totalLevel + ' → ' + db.totalLevel + ': ' + db.line);
      num('{{plain:menu.sync.dHp}}', da.hpMax, db.hpMax); }
    if (k === 'abil' && da && db) ABIL.forEach(x => num(ABIL_NAME[x], da.score[x], db.score[x]));
    if (k === 'spells') list(names(a.spells), names(b.spells));
    if (k === 'feats') list(feats(a), feats(b));
    if (k === 'profs' && da && db) { list(profs(da), profs(db));
      // ability score increases from feats and level-ups are modifiers: the scores they change, when the base scores didn't
      if (canon([a.stats, a.bonusStats, a.overrideStats]) === canon([b.stats, b.bonusStats, b.overrideStats])) ABIL.forEach(x => num(ABIL_NAME[x], da.score[x], db.score[x])); }
    if (k === 'coins') COINS.forEach(([c]) => num(c, +(a.currency || {})[c] || 0, +(b.currency || {})[c] || 0));
    if (k === 'conds') { const cn = d => CONDS.filter(c => (d.conditions || []).includes(c[1])).map(c => c[0]);
      list(cn(a), cn(b)); num('{{plain:menu.sync.gExhaustion}}', +a.exhaustion || 0, +b.exhaustion || 0);
      if (!!a.inspiration !== !!b.inspiration) out.push(b.inspiration ? '{{plain:menu.sync.gInspOn}}' : '{{plain:menu.sync.gInspOff}}'); }
    if (k === 'pets') list(names(a.creatures), names(b.creatures));
    if (k === 'slots') { (b.slotsUsed || a.slotsUsed || []).forEach((_, i) => num('{{plain:menu.sync.uSlot level='+ORD(i+1)+'}}', +(a.slotsUsed || [])[i] || 0, +(b.slotsUsed || [])[i] || 0));
      const pa = (a.pactUsed || []).reduce((t, x) => t + (+x || 0), 0), pb = (b.pactUsed || []).reduce((t, x) => t + (+x || 0), 0); num('{{plain:menu.sync.uPact}}', pa, pb); }
    // HP: as this sheet would show it with D&D Beyond's damage taken (the HP max stays this sheet's unless Level comes in too)
    if (k === 'hp' && da) { const ha = a.hp || {}, hb = b.hp || {}; num('{{plain:menu.sync.uHpNow}}', da.hpCur, Math.max(0, da.hpMax - (+hb.removed || 0))); num('{{plain:menu.sync.uTemp}}', +ha.temp || 0, +hb.temp || 0); }
    if (k === 'uses') { const ua = syncUses(a), ub = syncUses(b);
      Object.keys(ua).filter(x => x in ub && ua[x][1] !== ub[x][1]).forEach(x => num(/^c\|/.test(x) ? '{{plain:menu.sync.uHitDice cls='+ua[x][0]+'}}' : ua[x][0], ua[x][1], ub[x][1])); }
    if (k === 'details' && a.name !== b.name) out.push(a.name + ' → ' + b.name);
  } catch (_) { /* a line is a description only: never in the way of a sync */ }
  if (!out.length) out.push('{{plain:menu.sync.gOther}}');
  if (k === 'hp' && played) out.push('{{plain:menu.sync.gLevelReset}}');   // picking it resets the HP played here (syncReset)
  return out.join(', ');
}
// The differences between the stored character a and D&D Beyond's b (both compact): [{k, t, d, item?}], items first
// (k 'i:<inventory id>'), then the groups (k from SYNC_GROUPS). t: the line's name, d: what changed.
function syncRows(a, b){
  const defs = syncDefs(a, b), rows = [], im = (d, def) => (d.mods || []).filter(m => m.src === 'item' && m.comp === def);
  const ai = new Map((a.inventory || []).map(i => [String(i.id), i])), bi = new Map((b.inventory || []).map(i => [String(i.id), i]));
  // An item's texts only count when they really differ: one stored before v5 has no description (its new one alone is
  // no difference, like a missing list above), and a description cut shorter or longer (the size budget moved, §1
  // fitData) or left empty is the same text. The short text follows the description (left out when it's its start).
  const cutOf = (x, y) => { x = flatText(x).replace(/\s*…$/, ''); y = flatText(y).replace(/\s*…$/, ''); return !x || !y || x.startsWith(y) || y.startsWith(x); };
  const same = (o, n) => canon(Object.assign({}, o, { desc: undefined, text: undefined })) === canon(Object.assign({}, n, { desc: undefined, text: undefined }))
    && (!('desc' in o) || !('desc' in n) || (cutOf(o.desc, n.desc) && cutOf(o.text || o.desc, n.text || n.desc)));
  [...new Set([...ai.keys(), ...bi.keys()])].forEach(id => { const o = ai.get(id), n = bi.get(id);
    if (o && n && same(o, n) && canon(im(a, o.defId)) === canon(im(b, n.defId))) return;
    // (only the quantity or charges used differ, its own modifiers too are the same: a Usage row, review 12 Nov)
    const useOnly = !!o && !!n && same(syncUseFree(o), syncUseFree(n)) && canon(im(a, o.defId)) === canon(im(b, n.defId));
    rows.push({ k: 'i:' + id, t: String((n || o).name || '?'), d: syncItemLine(o, n), item: true, s: useOnly ? 'usage' : 'items' }); });
  // An item dropped, unequipped or (un)attuned here while D&D Beyond still has it as before (§2 GEAR): its own line
  // too. Before (Menno, 17 Nov), such a mark outlived every sync and the window never named it, so a spear set aside
  // here stayed off the sheet while D&D Beyond listed it equipped. Picking the line clears the marks (syncReset, or
  // syncGearClear for a full sync). gear: true, so leaving it out doesn't keep the update nudge asking (syncMerge).
  // Only the owner's own tracker; an item that has a line already gets its marks cleared by that line.
  if (!VIEW) Object.entries(GEAR || {}).forEach(([id, g]) => { const o = ai.get(id), n = bi.get(id);
    if (!o || !n || rows.some(r => r.k === 'i:' + id)) return;
    const d = syncGearLine(g, n); if (d) rows.push({ k: 'i:' + id, t: String(n.name || '?'), d, item: true, s: 'items', gear: true }); });
  let da = null, db = null; try { da = derive(JSON.parse(JSON.stringify(a))); db = derive(JSON.parse(JSON.stringify(b))); } catch (_) { da = db = null; }
  let played = false; try { const f = freshState(); played = ['hp', 'temp', 'dsS', 'dsF', 'hd'].some(k => canon(S[k]) !== canon(f[k])); } catch (_) { played = false; }
  SYNC_GROUPS.forEach(g => { if (syncView(g.k, a, b, defs) !== syncView(g.k, b, a, defs)) rows.push({ k: g.k, t: g.t, n: g.n, s: g.s, d: syncGroupLine(g.k, a, b, da, db, played), inc: g.inc || '' }); });
  // Usage that isn't a whole field: the damage taken and temporary HP, and the used counts of what both sides have
  const hpUse = d => canon([+(d.hp || {}).removed || 0, +(d.hp || {}).temp || 0]);
  const usesBoth = (x, y) => { const ux = syncUses(x), uy = syncUses(y); return canon(Object.keys(ux).filter(k => k in uy).sort().map(k => [k, ux[k][1]])); };
  SYNC_USAGE.forEach(g => { if (g.k === 'hp' ? hpUse(a) !== hpUse(b) : usesBoth(a, b) !== usesBoth(b, a)) rows.push({ k: g.k, t: g.t, n: g.n, s: g.s, d: syncGroupLine(g.k, a, b, da, db, played), inc: '' }); });
  return rows;
}
// The new stored character: a (stored) with only the parts in keys (a Set of row keys) taken from b (D&D Beyond).
// Pure: copies in, a new object out; a's syncedAt and ddbModified stay. A picked item comes with its own definition
// (the whole compact entry) and its own modifiers; weights, attunement counts and charges follow from derive() and
// §2 as for any item. Unpicked parts stay exactly as they were, a removed item that isn't picked included.
function syncPart(a, b, keys){
  const old = JSON.parse(JSON.stringify(a)), nw = JSON.parse(JSON.stringify(b)), out = JSON.parse(JSON.stringify(a)), defs = syncDefs(old, nw);
  const same = (cs, name) => (cs || []).find(c => c.name === name);
  // classes: levels from 'level' (each class keeps its features), then features from 'feats' (by class name)
  if (keys.has('level')) { out.classes = (nw.classes || []).map(c => Object.assign({}, c, { features: (same(old.classes, c.name) || {}).features || [] })); out.hp = nw.hp; out.xp = nw.xp; }
  if (keys.has('feats')) out.classes = (out.classes || []).map(c => Object.assign({}, c, { features: (same(nw.classes, c.name) || c).features || [] }));
  SYNC_GROUPS.forEach(g => { if (!keys.has(g.k) || g.k === 'level') return;
    syncFields(g.k, old, nw).forEach(f => { if (f === 'mods') return; if (f in nw) out[f] = nw[f]; else delete out[f]; }); });
  // items, by D&D Beyond inventory id: a picked one changed or removed in place, a picked new one at the end
  const picked = i => keys.has('i:' + String(i.id)), bi = new Map((nw.inventory || []).map(i => [String(i.id), i])), had = new Set((old.inventory || []).map(i => String(i.id)));
  out.inventory = (old.inventory || []).flatMap(i => !picked(i) ? [i] : bi.has(String(i.id)) ? [bi.get(String(i.id))] : [])
    .concat((nw.inventory || []).filter(i => picked(i) && !had.has(String(i.id))));
  // containers: an item whose bag or chest isn't in the result (a picked item whose new container wasn't picked, or a
  // picked removed container) falls out into the main pack, never pointing at a container that isn't there
  const known = new Set(old.inventory.concat(nw.inventory).map(i => i.id)), here = new Set(out.inventory.map(i => i.id));
  out.inventory = out.inventory.map(i => i.cont != null && known.has(i.cont) && !here.has(i.cont) ? (j => { delete j.cont; j.inPack = false; return j; })(Object.assign({}, i)) : i);
  // modifiers: the items' own from the side each item came from, the rest from the side 'profs' came from
  const pickedDefs = new Set(old.inventory.concat(nw.inventory).filter(picked).map(i => i.defId)), held = [...new Set(out.inventory.map(i => i.defId))];
  out.mods = (keys.has('profs') ? nw : old).mods.filter(m => !(m.src === 'item' && defs.has(m.comp)))
    .concat(held.flatMap(def => (pickedDefs.has(def) ? nw : old).mods.filter(m => m.src === 'item' && m.comp === def)));
  // Usage that isn't a whole field (#95): D&D Beyond's when picked, else as stored, whatever else came in (Level brings
  // D&D Beyond's HP max and hit dice, Features new actions; the damage taken and the used counts stay unless picked)
  const hs = (keys.has('hp') ? nw : old).hp || {};
  if (out.hp && typeof out.hp === 'object') out.hp = Object.assign({}, out.hp, { removed: +hs.removed || 0, temp: +hs.temp || 0 });
  syncUsesFrom(out, keys.has('uses') ? nw : old);
  return out;
}
// What a sync of some parts saves (pick from syncChoose: keys, partAt), from D&D Beyond's answer full. Leaves a note
// for this device's tracker (syncPartApply runs it after the reload). The Wild Magic surge table on this device
// (surgeKeep, §2) is only read again when the features come in.
function syncMerge(full, pick){
  const keys = pick.keys, a = syncStored(), b = compact(full);
  if (keys.has('feats')) surgeKeep(full);
  const out = fitData(syncPart(a, b, keys)); out.partAt = pick.partAt;   // (kept under the server's size limit like compact(), §1)
  // Only Usage left out (#95: off by default, so it differs after most sessions): D&D Beyond's time is taken, so the
  // update nudge waits for its next change instead of asking again every hour; the Sync window still lists them
  if (syncRows(a, b).every(r => keys.has(r.k) || r.s === 'usage' || r.gear)) out.ddbModified = b.ddbModified;
  ls.set(SKEY + '-part', Object.assign({ at: pick.partAt }, syncResetNote(keys, a, b)));
  return out;
}
// What a pick (keys) resets in the tracker: {groups, ids (picked inventory ids), names (their item names, either side),
// gear ({id: {q, e, a?}}: D&D Beyond's new quantity, equipped flag and, for an item that needs attunement, attuned
// flag (1 / 0) of each picked item it still lists)}
function syncResetNote(keys, a, b){
  const ids = [...keys].filter(k => /^i:/.test(k)).map(k => k.slice(2));
  const names = [...new Set((a.inventory || []).concat(b.inventory || []).filter(i => ids.includes(String(i.id))).map(i => i.name))];
  const gear = syncGearOf(b.inventory, ids);
  // hpUp: how much the HP max grows (or shrinks) with what came in, without Usage's HP, so the damage taken here stays (#95)
  // (whatever moved the max: Level, Ability scores, Features such as Tough, an item; review 12 Nov)
  let hpUp = 0; if (!keys.has('hp')) try { const o = syncPart(a, b, keys); hpUp = derive(o).hpMax - derive(JSON.parse(JSON.stringify(a))).hpMax; } catch (_) { hpUp = 0; }
  return { groups: [...keys].filter(k => !/^i:/.test(k)), ids, names, gear, hpUp: Number.isFinite(hpUp) ? hpUp : 0 };
}
// {id: {q, e, a?}}: D&D Beyond's quantity, equipped and (needs attunement) attuned flags of the entries of inv with these ids
function syncGearOf(inv, ids){
  const gear = {}; (inv || []).forEach(i => { if (ids.includes(String(i.id))) gear[String(i.id)] = Object.assign({ q: Math.max(0, Math.floor(+i.qty || 0)), e: !!i.equipped }, i.attune ? { a: i.attuned ? 1 : 0 } : {}); });
  return gear;
}
// A full sync (Bring in all, after its "replace these values?"): the marks made here on items (dropped, unequipped,
// attuned; §2 GEAR) clear too, so every item is as D&D Beyond has it (Menno, 17 Nov). Before, freshState kept them
// whenever D&D Beyond hadn't changed that item. Set, not deleted, like a sync of some parts (syncReset), and saved
// on this device before the reload, so the new tracker starts without them.
function syncGearClear(raw){
  if (VIEW) return;
  const ids = Object.keys(GEAR || {}); if (!ids.length) return;
  let inv = []; try { inv = compact(raw).inventory; } catch (_) { inv = []; }
  S = syncReset(S, { groups: [], ids, names: [], gear: syncGearOf(inv, ids), hpUp: 0 }, freshState());
  save();
}
// Applies a reset note p to tracker s (a copy is fine) with the fresh values f (freshState()): what the picked parts
// own takes D&D Beyond's numbers, the rest stays. 'hp' resets HP, temporary HP and death saves (Level alone moves
// HP with the max), 'slots' the slots, 'uses' the hit dice, free casts and other uses, 'coins' the purse, 'conds' the conditions, exhaustion and
// inspiration, 'pets' the companions' HP; a picked item its drop / unequip / attunement (S.gear), its uses (S.spent) and charges.
// Gear facts and uses are set to "nothing changed here", never deleted (a fact is never deleted within one sync, §2:
// a deletion would beat another device's change as the newer one). The change list's Clear snapshot (s.base) gets
// the same values, so what came in never shows as a change to type into D&D Beyond (independent review, 4 Nov).
function syncReset(s, p, f){
  if (s.base && typeof s.base === 'object' && !Array.isArray(s.base)) { const b = Object.assign({}, s.base); delete b.base; s.base = syncReset(b, p, f); }
  const g = new Set(Array.isArray(p.groups) ? p.groups : []);
  // a note saved before #95 (no hpUp): Level brought HP and hit dice, Spells the slots and free casts, Features the uses
  if (!('hpUp' in p)) { if (g.has('level')) g.add('hp').add('uses'); if (g.has('spells')) g.add('slots').add('uses'); if (g.has('feats')) g.add('uses'); }
  const ids = (Array.isArray(p.ids) ? p.ids : []).map(String), names = (Array.isArray(p.names) ? p.names : []).map(String);
  const gear = p.gear && typeof p.gear === 'object' ? p.gear : {};
  const take = k => { if (k in f) s[k] = JSON.parse(JSON.stringify(f[k])); };
  // #95: HP and hit dice follow Usage ('hp', 'uses'), not Level. Level alone keeps the damage taken here: the HP grows
  // (or shrinks) with the max (p.hpUp), and a new class's hit dice start as D&D Beyond has them.
  if (g.has('hp')) ['hp', 'temp', 'dsS', 'dsF'].forEach(take);
  else if (Number.isFinite(+p.hpUp) && +p.hpUp && typeof s.hp === 'number') s.hp = Math.max(0, s.hp + +p.hpUp);
  if (g.has('uses')) take('hd');
  else if (g.has('level') && f.hd && typeof f.hd === 'object') s.hd = Object.assign({}, f.hd, s.hd && typeof s.hd === 'object' ? s.hd : {});
  // (and the hit dice ledger, §3: a new reset point per class at D&D Beyond's number, so older spends on any device stop
  // counting; not on the change list's snapshot, which has no ledger)
  if (g.has('uses') && s.hdl && typeof s.hdl === 'object') { s.hdl = Object.assign({}, s.hdl);
    Object.keys(s.hd || {}).forEach(c => { if (hdlKey(c + '|@')) s.hdl[c + '|@'] = { e: tick(), n: +s.hd[c] || 0 }; }); }
  if (g.has('coins')) ['coins', 'coinLog'].forEach(take);
  if (g.has('conds')) ['cond', 'exh', 'insp'].forEach(take);
  if (g.has('pets')) take('pet');
  // slots with 'slots', every other used count (features, free casts) with 'uses'; a counter this tracker doesn't have
  // yet (a feature or spell that just came in) starts as D&D Beyond has it
  RES.forEach(r => { const item = /^i_/.test(r.key);
    if ((g.has('slots') && r.slotLevel) || (g.has('uses') && !r.slotLevel && !item) || (item && names.includes(r.name)) || !(r.key in s)) take(r.key); });
  s.gear = Object.assign({}, s.gear || {}); s.spent = Object.assign({}, s.spent || {});
  ids.forEach(id => { const n = gear[id];
    if (!n) return Object.keys(s.gear).forEach(k => { if (k.slice(0, k.lastIndexOf(':')) === id) delete s.gear[k]; });   // gone from D&D Beyond: an unknown id, dropped anyway (§2 keepGear)
    s.gear[id+':q'] = n.q; s.gear[id+':e'] = n.e; s.gear[id+':lost'] = 0; s.gear[id+':eq'] = n.e;
    if (n.a === 0 || n.a === 1) { s.gear[id+':a'] = n.a; s.gear[id+':at'] = n.a; } });   // (attuned as D&D Beyond has it now)
  names.forEach(n => { if (n in s.spent) s.spent[n] = 0; });
  return s;
}
// The table changes (Notes → change list, changes() §10) that bringing in keys would lose: the lines that go away
// once the picked parts' tracker values are reset. Nothing for a pick that owns none of them (Menno, 4 Nov: taking
// D&D Beyond's new Oil count must not cost the HP and used items played here).
function syncLost(keys, a, b){
  const before = changes(), keep = S;
  // (Level's HP move with a new maximum, hpUp, keeps the damage taken here: nothing played is lost, so it's left out)
  try { S = syncReset(JSON.parse(JSON.stringify(S)), Object.assign(syncResetNote(keys, a, b), { hpUp: 0 }), freshState()); const after = changes().map(x => x.t); return before.filter(x => !after.includes(x.t)); }
  catch (_) { return before; }   // can't tell: warn about all of them
  finally { S = keep; }
}
// After the reload of a sync of some parts (this device, your own sheet): the tracker's values for what came in take
// D&D Beyond's (freshState, §3), as a full sync would for them; the rest stays. A picked item's drop or unequip
// (S.gear), uses (S.spent) and charges clear, so D&D Beyond wins for that item; 'hp' resets HP, temporary HP and
// death saves, 'slots' the slots, 'uses' the hit dice, free casts and other uses, 'coins' the purse, 'conds' the
// conditions, exhaustion and inspiration, 'pets' the companions' HP. Saved as changes made now, so the merge with
// the stored tracker and other devices (§3) takes them. Runs once, before the first paint (§99).
function syncPartApply(){
  if (VIEW) return;
  const key = SKEY + '-part', p = ls.get(key);
  if (!p) return;
  ls.del(key);
  if (typeof p !== 'object' || !p.at || p.at !== DATA.partAt) return;   // another sync, or this one didn't save
  syncReset(S, p, freshState());
  if (gearMoved()) { GEAR = gearEff(S.gear); mergeAdded(); Object.assign(D, derive(DATA)); }
  save();
}
// The pick window (#95): rows from syncRows in three sections (SYNC_SECTIONS), each a header with a switch for the
// whole section and a fold, shut when the window opens, with a one-line summary of what changed inside; opened, it
// lists the section's rows with a tick box each, as before. A section's rows start ticked when it's on: Skills and
// Items on, Usage off (Menno, 12 Nov), unless the player flipped a section's switch for this character before (kept
// on this device, SKEY + '-syncsec', when the window is confirmed). was: the rows ticked when it opens again (Go back).
// The main button says "Bring in all" or "Bring in N of M" (none ticked: it can't be pressed); a line under the list
// names what's left out (a whole section by its name). Resolves to the Set of ticked row keys, or null (Cancel).
// n: how many table changes this sheet has (Notes → change list): then a line says they stay unless picked.
function syncSecState(){ const v = ls.get(SKEY + '-syncsec'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
// a list as a phrase: "a", "a and b", "a, b and c"
const syncAnd = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' {{plain:menu.sync.sAnd}} ' + l[l.length - 1];
// a section's summary: what changed in it, short (item rows are counted, group rows named)
function syncSecLine(sec, rows){
  const its = rows.filter(r => r.item), grp = rows.filter(r => !r.item).map(r => r.n || r.t), bits = [];
  if (sec === 'items') { const nw = its.filter(r => r.d.startsWith('{{plain:menu.sync.iNew}}')).length, gone = its.filter(r => r.d === '{{plain:menu.sync.iGone}}').length, ch = its.length - nw - gone;
    if (nw) bits.push(nw === 1 ? '{{plain:menu.sync.sNewOne}}' : '{{plain:menu.sync.sNewMany n='+nw+'}}');
    if (ch) bits.push(ch === 1 ? '{{plain:menu.sync.sChangedOne}}' : '{{plain:menu.sync.sChangedMany n='+ch+'}}');
    if (gone) bits.push(gone === 1 ? '{{plain:menu.sync.sGoneOne}}' : '{{plain:menu.sync.sGoneMany n='+gone+'}}'); }
  else { bits.push(...grp); if (its.length) bits.push(its.length === 1 ? '{{plain:menu.sync.sCountOne}}' : '{{plain:menu.sync.sCountMany n='+its.length+'}}'); }
  const t = syncAnd(bits);
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function syncPickBox(rows, was, n){
  const M = rows.length, mem = syncSecState(), secs = SYNC_SECTIONS.filter(x => rows.some(r => r.s === x.s));
  const dflt = x => typeof mem[x.s] === 'boolean' ? mem[x.s] : x.on, on = r => was ? was.has(r.k) : dflt(SYNC_SECTIONS.find(x => x.s === r.s) || SYNC_SECTIONS[0]);
  const row = r => '<li><label class="pkrow"><input type="checkbox" data-pk="' + esc(r.k) + '"' + (on(r) ? ' checked' : '') + '><span class="pkt"><b>' + esc(r.t) + '</b><span class="chw">' + esc(r.d) + '</span>' + (r.inc ? '<span class="pkinc">' + esc(r.inc) + '</span>' : '') + '</span></label></li>';
  const sec = x => { const l = rows.filter(r => r.s === x.s), id = 'pks-' + x.s;
    return '<section class="pksec" data-sec="' + x.s + '"><div class="pksh"><button type="button" class="pkhb" data-pf="' + x.s + '" aria-expanded="false" aria-controls="' + id + '">'
      + '<span class="pkchev" aria-hidden="true"></span><span class="pkt"><b>' + esc(x.t) + '</b><span class="chw pksum">' + esc(syncSecLine(x.s, l)) + '</span></span></button>'
      + '<button type="button" class="sw" role="switch" data-ps="' + x.s + '" aria-checked="false" aria-label="{{attr:menu.sync.secSwitch}} ' + esc(x.t) + '"><span></span></button></div>'
      + '<div class="fold shut" id="' + id + '"><div class="foldin" inert><ul class="pklist">' + l.map(row).join('') + '</ul></div></div></section>'; };
  const body = '<p class="pkintro">{{menu.sync.pickIntro}}' + (n ? ' {{menu.sync.pickPlay}}' : '') + '</p>'
    + '<div class="syncwin syncpick">' + secs.map(sec).join('') + '</div>'
    + '<p class="small pknote" aria-live="polite"></p>';
  let keys = null, mine = null; const flipped = new Set();
  // (Cancel in plain words, whatever the look calls it elsewhere)
  const box = confirmBox('{{menu.sync.pickTitle}}', body, '{{menu.sync.bringAll}}', false, w => { keys = new Set([...w.querySelectorAll('[data-pk]:checked')].map(x => x.dataset.pk));
    // the sections whose switch the player flipped, remembered for this character once confirmed (#95)
    if (flipped.size) { mine = syncSecState(); flipped.forEach(x => { mine[x] = [...w.querySelectorAll('[data-sec="' + x + '"] [data-pk]')].some(c => c.checked); }); } }, '{{menu.sync.pickCancel}}');
  const w = document.body.lastElementChild, ok = w.querySelector('[data-m="1"]'), ticks = [...w.querySelectorAll('[data-pk]')];
  w.querySelector('.mbox').classList.add('pkbox');
  const inSec = x => ticks.filter(t => t.closest('[data-sec]').dataset.sec === x);
  const paint = () => { const n = ticks.filter(x => x.checked).length, note = w.querySelector('.pknote');
    // left out: a whole section by its name, else the single rows
    const left = secs.flatMap(x => { const t = inSec(x.s), off = t.filter(c => !c.checked); return off.length === t.length ? [x.t] : off.map(c => rows.find(r => r.k === c.dataset.pk).t); });
    ok.innerHTML = n === M ? '{{menu.sync.bringAll}}' : '{{menu.sync.bringSome n='+n+' total='+M+'}}'; ok.disabled = !n;
    secs.forEach(x => { const t = inSec(x.s), k = t.filter(c => c.checked).length, el = w.querySelector('[data-sec="' + x.s + '"]');
      const sw = el.querySelector('[data-ps]'); sw.setAttribute('aria-checked', String(k > 0));
      sw.setAttribute('aria-label', '{{plain:menu.sync.secSwitch}} ' + x.t + (k && k < t.length ? ' {{plain:menu.sync.secSome n='+k+' total='+t.length+'}}' : ''));
      el.querySelector('.pksum').textContent = syncSecLine(x.s, rows.filter(r => r.s === x.s)) + (k && k < t.length ? ' {{plain:menu.sync.secSome n='+k+' total='+t.length+'}}' : ''); });
    note.innerHTML = !n ? '{{menu.sync.pickNothing}}' : left.length ? '{{menu.sync.leftOut list='+esc(left.join(', '))+'}} {{menu.sync.pickKeep}}' : '';
    note.hidden = !note.innerHTML; };
  w.addEventListener('change', paint);
  w.addEventListener('click', e => {
    const sw = e.target.closest('[data-ps]');
    if (sw) { const t = inSec(sw.dataset.ps), to = !t.some(c => c.checked); t.forEach(c => { c.checked = to; }); flipped.add(sw.dataset.ps); return paint(); }
    const hb = e.target.closest('[data-pf]'); if (!hb) return;
    const f = w.querySelector('#pks-' + hb.dataset.pf), open = f.classList.contains('shut');
    f.classList.toggle('shut', !open); f.firstElementChild.inert = !open; hb.setAttribute('aria-expanded', String(open));
  });
  paint();
  return box.then(v => { if (v && mine) ls.set(SKEY + '-syncsec', mine); return v ? keys : null; });
}
// After D&D Beyond's answer full is read (web app and claude.ai): what to bring in. → {all: true} (everything: the
// full sync, after a "replace these values?" when values here would be lost), {keys, partAt, took, left} (some
// parts: syncMerge; took / left: the lines brought in and the names left out, for the card after the reload), or null
// (Cancel). Nothing differs in what the sheet uses: a full sync, as before.
// Some parts: the "replace?" lists only the table changes those parts would reset (syncLost), and doesn't show when
// there are none; Go back returns to the pick window.
async function syncChoose(full){
  const a = syncStored(), b = compact(full), rows = syncRows(a, b), n = changes().length, vals = n===1 ? '{{menu.sync.valuesOne n='+n+'}}' : '{{menu.sync.valuesMany n='+n+'}}';
  let keys = null;
  for (;;) {
    if (rows.length) { keys = await syncPickBox(rows, keys, n); if (!keys) return null; }
    if (rows.length && keys.size < rows.length) {
      const lost = n ? syncLost(keys, a, b) : [], k = lost.length, lv = k===1 ? '{{menu.sync.valuesOne n='+k+'}}' : '{{menu.sync.valuesMany n='+k+'}}';
      if (k && !await confirmBox('{{menu.sync.replaceInThisSheet values='+lv+'}}', '<p>{{menu.sync.pickLost}}</p>' + changeListHtml(lost, '{{menu.sync.keepThem}}'), '{{menu.sync.replace}}', false, null, '<span aria-hidden="true">←</span> {{menu.sync.goBack}}')) continue;
      return { keys, partAt: new Date().toISOString(),
        took: rows.filter(r => keys.has(r.k)).map(r => r.t + ': ' + r.d), left: rows.filter(r => !keys.has(r.k)).map(r => r.t) };
    }
    if (!n || await confirmBox('{{menu.sync.replaceInThisSheet values='+vals+'}}', '<p>{{menu.sync.pressReplaceToUse}}</p><p>{{menu.sync.lostHere values='+vals+'}}</p><p>{{menu.sync.keepThem}}</p>', '{{menu.sync.replace}}', false, null, '<span aria-hidden="true">←</span> {{menu.sync.goBack}}')) return { all: true };
    if (!rows.length) return null;   // Go back with nothing to pick: back to the sheet
  }
}

// ── claude.ai: Pull and Push ───────────────────────────────────────────────────────────────────────────────
// ⬇️ PULL: D&D Beyond → this page. Two confirmations when it would overwrite table changes.
// Desktop app with its browser: done right here (fast, pullHere). Anywhere else: a cloud scheduled task does it and
// republishes the page, which reloads every open view (a few minutes). Errors become a message under the header.
async function pull(){
  if (window.SHEET) return syncWindow();   // web app: the Sync with D&D Beyond window
  if (syncing) return;
  const c = changes();
  syncing = true; syncBusy(true, 'pull');
  const done = html => { syncing = false; syncBusy(false, 'pull'); if (html != null) setMsg(html); };
  const mcp = window.claude && window.claude.use ? await window.claude.use('mcp') : null;
  if (!mcp) return done('{{menu.sync.syncingNeedsThisPage}}');
  try {
    await pullHere(mcp);
    done('{{menu.sync.syncedReloading}}');
  } catch (e) {
    const code = e && e.code;
    if (code === 'no_host' || code === 'server_not_connected') {   // no app browser here: hand it to the cloud (it brings in everything)
      if (c.length && !await pullAsk(c)) return done(null);
      try {
        await mcp.callTool(REMOTE, 'fire_trigger', { trigger_id: PACK.sync.pullTask, text: '{{plain:menu.sync.requestedFromTheApp app='+DATA.name+'}}' }, { cache:false });
        return done('{{menu.sync.claudeIsPullingFrom}}');
      } catch (e2) { return done(remoteMsg(e2 && e2.code, 'Pull')); }
    }
    const msgs = {
      not_in_manifest: '{{menu.sync.youTurnedOffBrowser}}',
      approval_required: '{{menu.sync.theClaudeAppNeeds}}',
      cancelled: '{{menu.sync.syncCancelled}}',
      not_writer: '{{menu.sync.onlySOwnerCan name='+esc(FIRST_NAME)+'}}', conflict: '{{menu.sync.anotherSaveLandedFirst}}',
      tool_error: '{{menu.sync.theClaudeAppS}}',
      no_data: '{{menu.sync.dndBeyondDidnT2}}',
      truncated: '{{menu.sync.theCharacterDataCame}}',
      wrong_char: '{{menu.sync.thatPageHeldA}}',
      no_save: '{{menu.sync.pulledTheLatestBut}}'
    };
    done(msgs[code] || ('{{menu.sync.syncFailed}}'+(code?' ('+esc(code)+')':'')+'. Try again in a moment.'));
  }
}
// The cloud pull brings in everything, unseen: two confirmations first when it would overwrite the table changes c.
async function pullAsk(c){
  if (!await confirmBox('{{menu.sync.pullFromDndBeyond}}', changeListHtml(c, (c.length===1 ? '{{menu.sync.pullLoseOne}}' : '{{menu.sync.pullLoseMany n='+c.length+'}}')), '{{menu.sync.continue}} <span aria-hidden="true">→</span>', false)) return false;
  return confirmBox((c.length===1 ? '{{menu.sync.overwriteOne n='+c.length+'}}' : '{{menu.sync.overwriteMany n='+c.length+'}}'), '{{menu.sync.theyLlBeGone}}', '{{menu.sync.pullAnyway}}', true);
}
// The fast path: open D&D Beyond's character JSON in the Claude app's own browser (reusing the tab id saved in ls),
// read the page text, check it's this character, let the player pick what to bring in (syncChoose, as in the web
// app), rebuild the page and republish it. Throws {code} (see pull's messages); 'no_host' / 'server_not_connected'
// mean there is no app browser, so pull hands over to the cloud.
async function pullHere(mcp){
  const fail = code => { throw {code}; };
  const listed = await mcp.listTools(HOST).catch(() => null);
  if (!listed || !listed.servers || !listed.servers.length) fail('no_host');
  const URL = 'https://character-service.dndbeyond.com/character/v5/character/' + DATA.id;
  setMsg('{{menu.sync.openingYourCharacterIn}}');
  let tabId = ls.get(PACK.id+'-tab');
  if (tabId) { try { await mcp.callTool(HOST, 'navigate', {tabId, url: URL}, {cache:false}); } catch(e){ if (e && e.code === 'server_not_connected') throw e; tabId = null; } }
  if (!tabId) {
    const res = await mcp.callTool(HOST, 'preview_start', {url: URL}, {cache:false});
    const m = textOf(res).match(/tabId[\s:"]+([A-Za-z0-9_-]+)/); tabId = m ? m[1] : null; ls.set(PACK.id+'-tab', tabId);
  }
  setMsg('{{menu.sync.readingDndBeyond}}');
  const page = await mcp.callTool(HOST, 'get_page_text', tabId ? {tabId, max_chars: 3000000} : {max_chars: 3000000}, {cache:false});
  const text = textOf(page);
  let full = null; try { full = extractJson(text); } catch(e){}
  if (!full || !full.data) fail(/truncated/i.test(text) ? 'truncated' : 'no_data');
  if (full.data.id !== DATA.id) fail('wrong_char');
  const pick = await syncChoose(full);
  if (!pick) fail('cancelled');
  const art = await window.claude.use('artifact');
  if (!art) fail('no_save');
  setMsg('{{menu.sync.savingTheNewVersion}}');
  // (a full sync clears the marks made here on items first, like the web app's syncRun: syncGearClear)
  if (pick.all) syncGearClear(full);
  await art.publish(buildDoc(pick.all ? syncCompact(full) : syncMerge(full, pick)));
}

// ⬆️ PUSH: this app's changes → D&D Beyond. Two confirmations, the first showing exactly what goes over.
// A scheduled task on Menno's computer enters them in Chrome (signed in to D&D Beyond), then fires pull,
// so this page comes back with D&D Beyond's numbers and an empty change list.
async function push(){
  if (syncing) return;
  const c = changes();
  if (!c.length) return setMsg('{{menu.sync.nothingToPushThe}}');
  if (!await confirmBox((c.length===1 ? '{{menu.sync.pushAskOne n='+c.length+'}}' : '{{menu.sync.pushAskMany n='+c.length+'}}'), changeListHtml(c, '{{menu.sync.claudeWillOpenYour}}'), '{{menu.sync.next}} <span aria-hidden="true">→</span>', false)) return;
  if (!await confirmBox('{{menu.sync.editYourDndBeyond}}', '{{menu.sync.keepYourComputerOn}}', '{{menu.sync.pushNow}}', false)) return;
  syncing = true; syncBusy(true, 'push');
  const done = html => { syncing = false; syncBusy(false, 'push'); setMsg(html); };
  const mcp = window.claude && window.claude.use ? await window.claude.use('mcp') : null;
  if (!mcp) return done('{{menu.sync.pushingNeedsThisPage}}');
  try {
    await mcp.callTool(REMOTE, 'fire_trigger', { trigger_id: PACK.sync.pushTask, text: changesText() }, { cache:false });
    done((c.length===1 ? '{{menu.sync.pushingOne n='+c.length+'}}' : '{{menu.sync.pushingMany n='+c.length+'}}'));
  } catch (e) { done(remoteMsg(e && e.code, 'Push')); }
}

// ── Updates from D&D Beyond: the nudge and "what changed" (web app) ────────────────────────────────────────────
// D&D Beyond stays where characters are built and levelled; this sheet is where they're played. So:
//   • When your own sheet opens (online, at most once an hour per character), the server reads D&D Beyond once. If
//     the character was changed there after this sheet's last sync, a card asks whether to update (syncNudge). Not
//     now hides it until D&D Beyond changes again. Update uses that same reading (no second fetch).
//   • Before any sync (this card or ☰ → Sync) a summary of the sheet is kept in sessionStorage; after the reload the
//     new sheet is compared with it and a card lists what changed (level, HP max, AC, abilities, spells, features,
//     items). The play state starts over with a sync, as always: the card says so when there are changes here that
//     D&D Beyond doesn't have yet (the Notes change list).
const SYNC_CHECK_MS = 3600000;
const syncKey = k => 'dt-sync-' + k + '-' + DATA.id;
const ss2 = { get: k => { try { return sessionStorage.getItem(k); } catch (_) { return null; } }, set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (_) {} } };
// what the "what changed" card compares: plain values and name lists
function syncSummary(){
  const names = l => (l || []).map(x => x && x.name).filter(Boolean);
  return { at: DATA.syncedAt, level: D.totalLevel, classes: (DATA.classes || []).map(k => k.name + (k.sub ? ' (' + k.sub + ')' : '') + ' ' + k.level),
    hp: D.hpMax, ac: D.ac, speed: D.speedM, pb: D.pb, scores: ABIL.map(a => D.score[a]),
    spells: names(DATA.spells), feats: names(DATA.feats), actions: names(DATA.actions), items: [...new Set(names(DATA.inventory))],
    // items dropped or (un)equipped here (S.gear, §2): [id, name], to tell which of them D&D Beyond took over
    gear: Object.keys(GEAR).map(id => [id, (DDB_INV.find(i => String(i.id) === id) || {}).name]).filter(x => x[1]) };
}
// the lines of the card: "Level 6 → 7: Wizard 7", "New spells: Fireball, Counterspell" …
function syncDiff(a, b){
  const out = [], num = (label, x, y, unit) => { if (x !== y && x != null && y != null) out.push(label + ' ' + x + (unit || '') + ' → ' + y + (unit || '')); };
  const list = (label, gone, x, y) => { const add = y.filter(n => x.indexOf(n) < 0), del = x.filter(n => y.indexOf(n) < 0);
    if (add.length) out.push(label + ': ' + add.join(', ')); if (del.length) out.push(gone + ': ' + del.join(', ')); };
  if (a.level !== b.level || a.classes.join() !== b.classes.join()) out.push('{{plain:menu.sync.dLevel}} ' + a.level + ' → ' + b.level + ': ' + b.classes.join(' / '));
  num('{{plain:menu.sync.dHp}}', a.hp, b.hp); num('{{plain:menu.sync.dAc}}', a.ac, b.ac); num('{{plain:menu.sync.dSpeed}}', a.speed, b.speed, ' m');
  if (a.pb !== b.pb) out.push('{{plain:menu.sync.dPb}} +' + a.pb + ' → +' + b.pb);
  ABIL.forEach((ab, i) => num(ABIL_NAME[ab], a.scores[i], b.scores[i]));
  list('{{plain:menu.sync.dNewSpells}}', '{{plain:menu.sync.dGoneSpells}}', a.spells, b.spells);
  list('{{plain:menu.sync.dNewFeats}}', '{{plain:menu.sync.dGoneFeats}}', a.feats.concat(a.actions), b.feats.concat(b.actions));
  list('{{plain:menu.sync.dNewItems}}', '{{plain:menu.sync.dGoneItems}}', a.items, b.items);
  // gear dropped or (un)equipped here whose change D&D Beyond took over (it changed there too, or the item is gone)
  const back = [...new Set((a.gear || []).filter(([id]) => !(b.gear || []).some(x => x[0] === id)).map(x => x[1]))];
  if (back.length) out.push('{{plain:menu.sync.dGearReset}}: ' + back.join(', '));
  return out;
}
// called before a sync: remember the sheet as it is (for a sync of some parts only, pick also says which sync it is,
// DATA.partAt after it, and what came in and what was left out)
const syncRemember = pick => ss2.set(syncKey('before'), JSON.stringify(Object.assign(syncSummary(), pick && !pick.all ? { part: pick.partAt, took: pick.took, left: pick.left } : {})));
// After a reload: the "what changed" card, once
function syncChangedCard(){
  let a = null; try { a = JSON.parse(ss2.get(syncKey('before')) || 'null'); } catch (_) {}
  // nothing remembered, or this is still the same sync (a sync of some parts keeps syncedAt and sets DATA.partAt)
  if (!a || (a.at === DATA.syncedAt && !(a.part && a.part === DATA.partAt))) return;
  ss2.set(syncKey('before'), null);
  let lines = syncDiff(a, syncSummary());
  if (!lines.length && a.part && Array.isArray(a.took)) lines = a.took.map(String);   // some parts: what came in, when the summary can't tell
  const left = a.part && Array.isArray(a.left) ? a.left.map(String) : [];
  // only when something changed: "nothing looks different" told nothing (the sync shows its own "done"), and it could
  // turn up out of context, e.g. on an offline reload after a sync started as the connection dropped (Menno, 1 Nov)
  if (!lines.length && !left.length) return;
  syncCard('<b>{{menu.sync.updatedTitle}}</b>' + '<ul class="snlist">' + lines.map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>'
      + (left.length ? '<p class="small muted snleft">{{menu.sync.leftOut list='+esc(left.join(', '))+'}}</p>' : ''),
    '<button type="button" class="btn primary" data-sn="ok">' + WORD.ok + '</button>');
}
// a card at the bottom of the screen (one at a time); buttons carry data-sn
function syncCard(html, buttons){
  const old = $('#syncnudge'); if (old) old.remove();
  const el = document.createElement('div'); el.id = 'syncnudge'; el.className = 'syncnudge'; el.setAttribute('role', 'status');
  el.innerHTML = '<div class="snbody">' + html + '</div><div class="snrow">' + buttons + '</div>';
  document.body.appendChild(el); return el;
}
// The check on open (own web sheet only; never on try-out, copied or shared sheets)
async function syncCheck(){
  if (!window.SHEET || !window.SHEET.peek || VIEW || window.SHEET.copy || window.SHEET.trial || !navigator.onLine) return;
  const last = +(ls.get(syncKey('checked')) || 0); if (Date.now() - last < SYNC_CHECK_MS) return;
  ls.set(syncKey('checked'), String(Date.now()));
  let raw; try { raw = await window.SHEET.peek(); } catch (_) { return; }
  const L = syncLive(raw); if (L) { LIVE = L; paintChanges(); }   // the Notes change list compares with it too
  const when = raw && raw.data && raw.data.dateModified, t = Date.parse(when || '');
  // D&D Beyond's time against D&D Beyond's time when the sheet has it (no device clock involved); older sheets: the sync time
  const newer = DATA.ddbModified ? when !== DATA.ddbModified && t > Date.parse(DATA.ddbModified) : t > Date.parse(DATA.syncedAt) + 60000;
  if (!t || !newer || ls.get(syncKey('snoozed')) === when) return;
  const n = changes().length;
  const el = syncCard('<b>{{menu.sync.nudgeTitle name=' + esc(FIRST_NAME) + '}}</b><p class="small muted">{{menu.sync.nudgeWhen when=' + esc(new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + '}}</p>'
      + (n ? '<p class="small snwarn">' + (n === 1 ? '{{menu.sync.nudgeLoseOne}}' : '{{menu.sync.nudgeLoseMany n=' + n + '}}') + '</p>' : ''),
    '<button type="button" class="btn" data-sn="later">{{menu.sync.notNow}}</button><button type="button" class="btn primary" data-sn="go">{{menu.sync.update}}</button>');
  el.raw = raw; el.when = when; el.at = Date.now();
}
// the card's buttons
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('#syncnudge [data-sn]'); if (!b) return;
  const el = $('#syncnudge'), what = b.dataset.sn;
  if (what === 'later' && el.when) ls.set(syncKey('snoozed'), el.when);
  if (what !== 'go') return el.remove();
  if (syncing) return; el.remove();
  // the same choice as ☰ → Sync (syncChoose). A reading older than two minutes (the card sat open): read D&D Beyond
  // again, so a later edit isn't missed
  syncRun(Date.now() - (el.at || 0) < 120000 ? el.raw : null);
});
