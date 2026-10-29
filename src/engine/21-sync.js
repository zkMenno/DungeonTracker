/* ============================================================================
   §21 SYNC — D&D Beyond → this sheet, and this sheet's changes → D&D Beyond; then the engine starts
   Web app (window.SHEET set): ☰ → Sync opens one window (syncWindow); the server fetches D&D Beyond.
   claude.ai: ⬇️ Pull reads D&D Beyond in the Claude app's browser and republishes this page (buildDoc), or fires a
   cloud scheduled task when there's no app browser; ⬆️ Push fires a scheduled task that types the changes in.
   Defines: textOf, extractJson, prefixHtml, buildDoc, REMOTE, changeListHtml, syncBusy, remoteMsg, syncWhen,
   syncTableHtml, syncFx, syncWindow, pull, pullHere, push, and the update nudge: syncSummary, syncDiff, syncRemember,
   syncChangedCard, syncCard, syncCheck. Uses changes/changesText (§10), compact (§01),
   confirmBox (§17), setMsg (§15), HOST, ls, PACK, DATA, THEME (§02).
   Order: this is the last section with code that runs at load. The end of this file wraps three paint functions,
   calls render() and bootStore(), and starts the MutationObserver that decorates new nodes. §22 only defines
   functions and constants that are used after a tap, so it can follow.
   ============================================================================ */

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
const syncWhen = () => new Date(DATA.syncedAt).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
// Part 1's table: one row per difference, with this sheet's value next to D&D Beyond's.
function syncTableHtml(c){
  return '<div class="synctabw"><table class="synctab"><thead><tr><th>{{menu.sync.what}}</th><th>{{menu.sync.thisSheet}}</th><th>{{menu.sync.dndBeyond}}</th></tr></thead><tbody>'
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
// Open the Sync window (closing the ☰ menu). Get D&D Beyond's version → confirm the replacement if values would be
// lost (Go back reopens the window) → window.SHEET.pull saves the compacted data on the server → ✓ and reload.
// A failure shows the server's message in a dialog.
async function syncWindow(){
  if (syncing || !window.SHEET) return;
  if (menuOpen) { menuOpen = false; paintMenu(); }
  const c = changes(), n = c.length, vals = n===1 ? '{{menu.sync.valuesOne n='+n+'}}' : '{{menu.sync.valuesMany n='+n+'}}';
  const body = '<p class="small muted synclast">{{menu.sync.lastSynced when='+esc(syncWhen())+'}}</p>'
    + '<section class="syncpart"><h4 class="synch"><span class="syncno">1</span>{{menu.sync.syncTheValuesIn}}</h4>'
    + (n ? '<p>{{menu.sync.dungeonTrackerCanOnly}}</p>' + syncTableHtml(c)
         : '<p class="syncok">{{menu.sync.thisSheetAndDnd}}</p>') + '</section>'
    + '<section class="syncpart"><h4 class="synch"><span class="syncno">2</span>{{menu.sync.syncTheValuesOf}}</h4>'
    + '<p>{{menu.sync.getYourCharacterS}}'+(n ? '{{menu.sync.andDndBeyondS values='+vals+'}}' : '.')+'</p></section>';
  if (!await confirmBox('{{menu.sync.syncWithDndBeyond}}', '<div class="syncwin">'+body+'</div>', '{{menu.sync.getDndBeyondS}}', false, null, '{{menu.sync.back}}')) { if (!menuOpen && typeof toggleMenu === 'function') toggleMenu(); return; }   // Back: to the ☰ menu it came from
  if (n && !await confirmBox('{{menu.sync.replaceInThisSheet values='+vals+'}}', '{{menu.sync.pressReplaceToUse values='+vals+'}}', '{{menu.sync.replace}}', false, null, '{{menu.sync.goBack}}')) return syncWindow();
  syncing = true; let fx = syncFx('busy'); syncRemember();   // the "what changed" card after the reload
  try {
    await window.SHEET.pull(compact);
    fx = syncFx('done', fx); setTimeout(() => location.reload(), reduceMotion() ? 600 : 1400);
  } catch (e) {
    syncing = false; syncFx('off', fx); ss2.set(syncKey('before'), null);
    await confirmBox('{{menu.sync.couldnTSync}}', esc((e && e.message) || '{{plain:menu.sync.dndBeyondDidnT}}').replace(/&amp;amp;/g,'&amp;'), WORD.ok, false, null, '{{menu.sync.close}}');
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
  if (c.length) {
    if (!await confirmBox('{{menu.sync.pullFromDndBeyond}}', changeListHtml(c, (c.length===1 ? '{{menu.sync.pullLoseOne n='+c.length+'}}' : '{{menu.sync.pullLoseMany n='+c.length+'}}')), '{{menu.sync.continue}}', false)) return;
    if (!await confirmBox((c.length===1 ? '{{menu.sync.overwriteOne n='+c.length+'}}' : '{{menu.sync.overwriteMany n='+c.length+'}}'), '{{menu.sync.theyLlBeGone}}', '{{menu.sync.pullAnyway}}', true)) return;
  }
  syncing = true; syncBusy(true, 'pull');
  const done = html => { syncing = false; syncBusy(false, 'pull'); setMsg(html); };
  const mcp = window.claude && window.claude.use ? await window.claude.use('mcp') : null;
  if (!mcp) return done('{{menu.sync.syncingNeedsThisPage}}');
  try {
    await pullHere(mcp);
    done('{{menu.sync.syncedReloading}}');
  } catch (e) {
    const code = e && e.code;
    if (code === 'no_host' || code === 'server_not_connected') {   // no app browser here: hand it to the cloud
      try {
        await mcp.callTool(REMOTE, 'fire_trigger', { trigger_id: PACK.sync.pullTask, text: '{{menu.sync.requestedFromTheApp app='+DATA.name+'}}' }, { cache:false });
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
// The fast path: open D&D Beyond's character JSON in the Claude app's own browser (reusing the tab id saved in ls),
// read the page text, check it's this character, rebuild the page and republish it. Throws {code} (see pull's
// messages); 'no_host' / 'server_not_connected' mean there is no app browser, so pull hands over to the cloud.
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
  const art = await window.claude.use('artifact');
  if (!art) fail('no_save');
  setMsg('{{menu.sync.savingTheNewVersion}}');
  await art.publish(buildDoc(compact(full)));
}

// ⬆️ PUSH: this app's changes → D&D Beyond. Two confirmations, the first showing exactly what goes over.
// A scheduled task on Menno's computer enters them in Chrome (signed in to D&D Beyond), then fires pull,
// so this page comes back with D&D Beyond's numbers and an empty change list.
async function push(){
  if (syncing) return;
  const c = changes();
  if (!c.length) return setMsg('{{menu.sync.nothingToPushThe}}');
  if (!await confirmBox((c.length===1 ? '{{menu.sync.pushAskOne n='+c.length+'}}' : '{{menu.sync.pushAskMany n='+c.length+'}}'), changeListHtml(c, '{{menu.sync.claudeWillOpenYour}}'), '{{menu.sync.next}}', false)) return;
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
    spells: names(DATA.spells), feats: names(DATA.feats), actions: names(DATA.actions), items: [...new Set(names(DATA.inventory))] };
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
  return out;
}
// called before a sync: remember the sheet as it is
const syncRemember = () => ss2.set(syncKey('before'), JSON.stringify(syncSummary()));
// After a reload: the "what changed" card, once
function syncChangedCard(){
  let a = null; try { a = JSON.parse(ss2.get(syncKey('before')) || 'null'); } catch (_) {}
  if (!a || a.at === DATA.syncedAt) return;   // nothing remembered, or this is still the same sync
  ss2.set(syncKey('before'), null);
  const lines = syncDiff(a, syncSummary());
  syncCard('<b>{{menu.sync.updatedTitle}}</b>' + (lines.length ? '<ul class="snlist">' + lines.map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>' : '<p class="small muted">{{menu.sync.updatedNothing}}</p>'),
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
  if (syncing) return; syncing = true; el.remove(); syncRemember();
  let fx = syncFx('busy');
  // a reading older than two minutes (the card sat open): read D&D Beyond again, so a later edit isn't missed
  try { await window.SHEET.pull(compact, Date.now() - (el.at || 0) < 120000 ? el.raw : null); fx = syncFx('done', fx); setTimeout(() => location.reload(), reduceMotion() ? 600 : 1400); }
  catch (err) { syncing = false; syncFx('off', fx); ss2.set(syncKey('before'), null);
    await confirmBox('{{menu.sync.couldnTSync}}', esc((err && err.message) || '{{plain:menu.sync.dndBeyondDidnT}}'), WORD.ok, false, null, '{{menu.sync.close}}'); }
});

// ── Start ──────────────────────────────────────────────────────────────────────────────────────────────────
// Every drawer repaint re-checks whether it needs the "scroll for more" strip: the three paint functions are
// replaced on window with wrappers that call markScroll (§18) after them; done before render() so the first paint
// is wrapped too.
[['paintMenu','#menubox'], ['paintRollBox','#rollbox'], ['paintRest','#restbox']].forEach(([fn, sel]) => {
  const orig = window[fn]; window[fn] = function(){ const r = orig.apply(this, arguments); markScroll($(sel)); return r; };
});
// draw the sheet, then connect the tracker and notes store (§17)
render();
bootStore();
// web app: what changed after a sync, else (at most hourly) whether D&D Beyond has a newer version
if (window.SHEET && !VIEW) { syncChangedCard(); if (!$('#syncnudge')) setTimeout(syncCheck, 2500); }
// Every dice mention anywhere gets the dice style, whatever painted it (bubbles, drawers, dialogs, roll cards…)
new MutationObserver(ms => { ms.forEach(m => m.addedNodes.forEach(n => {
  if (n.nodeType === 1) decorate(n); else if (n.nodeType === 3 && n.parentElement) decorate(n.parentElement);
})); }).observe(document.body, {childList:true, subtree:true});
