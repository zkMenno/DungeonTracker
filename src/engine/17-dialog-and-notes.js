// ── §17 Confirm dialog and notes: every delete or wipe asks first; story log, to-dos, party log ────────────
// confirmBox() is the one confirm dialog. The Notes tab keeps a log per character in
// PocketBase (via the db stand-in in web/sheet-boot.js: collections "notes" and "partynotes").
// bootStore() connects that db at startup (called from §99): notes, plus the shared play state S (§3).
// Defines: confirmBox, NOTES and the notes UI state, notesPanel, paintNotes, notesStore, addNote, setNoteScope,
//   subscribeNotes, bootStore, takeRemote, paintRemote, PARTY_LOG, pendingIds.
// Uses: STORE_SFX (§2); S, PREV, save, DB, PLAY_DOC, normalizeState, mergeState, sameState, seeTimes, stampChanges, landed, unmarked, allSent, DIRTY_OWN, ACCT, prefOld (§3); changesHtml,
//   paintRes, paintCoins, paintVitals, paintChanges, addedChanged, linkify, decorate (other sections, called later).
//   Without a db, notes stay on this device.
// #699 slice B: bootStore starts the account's settings (§3 ACCT) once the stored record was read, and takeRemote keeps
//   an older version's account settings from it (§3 prefOld) before they're dropped, for the account's one timed seed.
// ── Confirm dialog ─────────────────────────────────────────────────────────────────────────────────────────
// modalKeys(wrap, onEscape) → release(): a sheet window's keyboard (aria-modal; #525: copied by hand into two windows
// and missing from five). Escape calls onEscape (the window decides: close, or a step back); Tab and Shift+Tab go round
// the window's own controls, and focus that ended up outside comes back in (#314). release() stops it and puts the
// focus back where it was when the window opened.
function modalKeys(wrap, onEscape){
  const prev = document.activeElement;
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); onEscape(); return; }
    if (e.key !== 'Tab') return;
    const f = [...wrap.querySelectorAll('button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.getClientRects().length);
    if (!f.length) return;
    const i = f.indexOf(document.activeElement), inside = wrap.contains(document.activeElement);
    if (!inside || (e.shiftKey && i <= 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); e.stopPropagation(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); } };
  document.addEventListener('keydown', key, true);
  return () => { document.removeEventListener('keydown', key, true); if (prev && prev.focus && prev.isConnected) try { prev.focus({ preventScroll: true }); } catch (_) {} };
}
// Asks a yes/no question; resolves true for OK, false for Cancel, Escape or a click outside. title and body are HTML
// (callers escape data); body without a leading tag is wrapped in <p>. danger === false makes OK a plain primary
// button. no: the Cancel label (default a plain "Cancel", never the look's word: a way out of Delete or Overwrite must read plainly, #85). read(wrap): optional, called just before the dialog closes, to
// pick up what was typed in it. Focus returns to where it was.
function confirmBox(title, body, ok, danger, read, no){
  return new Promise(res => {
    // .confirm: a click in it never counts as a click outside the desktop window it was opened from (§4)
    const wrap = document.createElement('div'); wrap.className = 'modal confirm'; wrap.setAttribute('role','alertdialog'); wrap.setAttribute('aria-modal','true'); wrap.setAttribute('aria-labelledby','mtitle');
    wrap.innerHTML = '<div class="mbox"><h3 id="mtitle">'+title+'</h3>'+(body?(body[0]==='<'?body:'<p>'+body+'</p>'):'')+'<div class="mbtns"><button class="btn" data-m="0">'+(no||'{{sheet.words.cancel}}')+'</button><button class="btn '+(danger===false?'primary':'danger solid')+'" data-m="1">'+ok+'</button></div></div>';
    // Escape cancels; Tab stays inside (modalKeys)
    const release = modalKeys(wrap, () => done(false));
    const done = v => { if (read) try { read(wrap); } catch(_){} release(); wrap.remove(); res(v); };
    wrap.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b) done(b.dataset.m === '1'); else if (e.target === wrap) done(false); });
    document.body.appendChild(wrap); wrap.querySelector('[data-m="0"]').focus({preventScroll:true});
  });
}

// ── Notes: story log and to-dos ────────────────────────────────────────────────────────────────────────────
// NOTES: the notes on show; notesReady: loaded at least once; notesLocal: no db, kept on this device (NKEY);
// noteKind / noteFilter: the composer's type and the list filter; editing: id of the note being edited.
let NOTES = [], notesReady = false, notesLocal = false, noteKind = 'story', noteFilter = 'all', editing = null;
// an edit the db refused (#611): {id, text, session, stitle}; the reopened editor shows it instead of the stored note
let editDraft = null;
// A note deleted on another device while it was open here (#1333): Save's 404 marks the draft { gone }, and the editor then offers
// its words as a new note. Not being in NOTES isn't proof (a list read on a lapsed login is empty), so that alone only keeps the
// editor drawn. editNote: the note as it was when Edit was pressed; editAt: when a refused edit's editor came up (§20: a
// double tap on Save never presses the new button)
let editNote = null, editAt = 0;
// Refused edits that can't be open now, because another note or the other log is: [{ k: its log, note, draft }]. Each opens when that
// log is on show and nothing else is being edited, so a private note's words never stand in the party log.
const lateEdits = [];
// what the open editor's boxes hold
function editBoxes(){ const sv = parseInt(($('#note-sess')||{}).value, 10), st = $('#note-stitle');
  return Object.assign({ text: $('#note-edit').value.trim(), session: sv > 0 ? sv : 0 }, st ? { stitle: st.value.trim().slice(0, 80) } : {}); }
function editRefused(k, note, draft){
  if (editing === note.id) { editNote = note; editDraft = draft; editAt = Date.now(); return paintNotes(); }   // opened again meanwhile: it stays open, with what is typed by now
  lateEdits.push({ k, note, draft }); if (editing && k === noteScope) noteMsg('{{plain:sheet.messages.couldnTSaveThat}}');
  editBack();
}
// a refused edit that is open, before another note or log takes its place
function editPark(){ if (editing && editDraft && $('#note-edit')) lateEdits.push({ k: noteScope, note: editNote, draft: Object.assign({}, editDraft, editBoxes()) }); }
function editBack(){
  const i = editing ? -1 : lateEdits.findIndex(x => x.k === noteScope); if (i < 0) return;
  const x = lateEdits.splice(i, 1)[0]; editNote = x.note; editing = x.note.id; editDraft = x.draft; editAt = Date.now();
  paintNotes(); const t = $('#note-edit'); if (t) { t.focus({ preventScroll: true }); t.scrollIntoView({ block: 'nearest' }); }
}
// localStorage key for notes kept on this device (a private copy of a shared sheet keeps its notes here; STORE_SFX, §2)
const NKEY = PACK.id+'-notes-' + DATA.id + STORE_SFX;
// Session number: follows the highest session in the log unless you pick one with − / +; − below 1 means no number
// (pickedSession 0, shown "–"). A session can also have a title (Menno, 18 Nov): number and/or title, the date always.
let pickedSession = null, sessTitle = null;
// session number for a new note (at least PACK.firstSession); 0: no number
function curSession(){ return pickedSession != null ? pickedSession : Math.max(PACK.firstSession || 1, ...NOTES.map(n => +n.session || 0)); }
// the title a new note gets: what's typed, else the title of the newest note of the same numbered session
function curTitle(){ if (sessTitle != null) return sessTitle; const s = curSession(); if (!s) return '';
  const n = NOTES.filter(x => +x.session === s && x.stitle).sort((a,b) => b.at - a.at)[0]; return n ? n.stitle : ''; }
// repaint the session number and the title box (unless it's being typed in)
function paintSession(){ const o = $('#sessnum'); if (o) o.textContent = curSession() || '–';
  const t = $('#sesstitle'); if (t && document.activeElement !== t) t.defaultValue = t.value = curTitle(); }   // (its default too: keepTyped then knows typed from filled in)
// a note's heading: "Session 4: The Sunken Crypt, 18 Nov 2026", "Session 4, …", "The Sunken Crypt, …" or just the date
const noteHead = n => { const t = String(n.stitle || '').trim(), s = +n.session || 0;
  const lab = s && t ? '{{sheet.notes.sessionTitled n='+s+' t='+esc(t)+'}}' : s ? '{{sheet.notes.sessionN n='+s+'}}' : esc(t);
  return (lab ? lab + ', ' : '') + noteDate(n.at); };
// note date as "18 Oct 2026"
const noteDate = at => new Date(at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
// Notes tab: changes to enter, composer, the log
function notesPanel(){
  const k = (v,l) => '<button aria-pressed="'+(noteKind===v)+'" data-act="notekind" data-k="'+v+'">'+l+'</button>';
  // the sub-tabs: My notes · Party log (verified, in a campaign) · 🎲 Rolls (your own web sheet: rolls, tables, §23)
  const rolls = typeof SR !== 'undefined' && !!(SR && (SR.table || (typeof srPossible === 'function' && srPossible())));   // at a table, or could join one (§23)
  const seg = PARTY_LOG() || rolls ? '<div class="seg notescope" role="group" aria-label="{{attr:sheet.notes.whichNotes}}">'
        + '<button aria-pressed="'+(noteScope==='own')+'" data-act="notescope" data-k="own">{{sheet.notes.myNotes}}</button>'
        + (PARTY_LOG() ? '<button aria-pressed="'+(noteScope==='party')+'" data-act="notescope" data-k="party">{{sheet.notes.partyLog}}</button>' : '')
        + (rolls ? '<button aria-pressed="'+(noteScope==='rolls')+'" data-act="notescope" data-k="rolls">{{sheet.shared.rollsTab}}</button>' : '') + '</div>' : '';
  if (noteScope === 'rolls') return '<section class="card" id="notechanges">'+changesHtml()+'</section>' + seg + srPanel() + srTablesCard();
  return '<section class="card" id="notechanges">'+changesHtml()+'</section>' + seg
    + '<section class="card"><div class="cardhead"><h2><span class="emo" aria-hidden="true">'+(noteScope==='party'?'🍻':'📜')+'</span>'+(noteScope==='party' ? '{{sheet.notes.partyLog2}}' : WORD.log)+'</h2><span class="small muted" id="notewhere"></span></div>'
    + (VIEW ? '' : '<div class="composer"><div class="comphead"><label for="note-text" class="eyebrow">{{sheet.notes.newNote}}</label><div class="sess" role="group" aria-label="{{attr:sheet.notes.sessionNumber}}"><span class="eyebrow">{{sheet.notes.session}}</span><button class="iconbtn" data-act="sessstep" data-d="-1" aria-label="{{attr:sheet.notes.previousSession}}">−</button><output id="sessnum" class="num">'+curSession()+'</output><button class="iconbtn" data-act="sessstep" data-d="1" aria-label="{{attr:sheet.notes.nextSession}}">+</button></div></div>'
    + '<input id="sesstitle" class="sesstitle" type="text" maxlength="80" autocomplete="off" placeholder="{{attr:sheet.notes.sessionTitleHint}}" aria-label="{{attr:sheet.notes.sessionTitle}}" value="'+esc(curTitle())+'">'
    + '<textarea id="note-text" rows="3" maxlength="10000" placeholder="'+esc(WORD.notesHint(FIRST_NAME))+'"></textarea>'
    + '<div class="mode"><div class="seg" role="group" aria-label="{{attr:sheet.notes.noteType}}" id="notekinds">'+k('story','{{sheet.notes.story2}}')+k('todo','{{sheet.notes.toDo}}')+'</div><button class="btn primary" data-act="addnote">{{sheet.notes.addNote}}</button><span class="small muted" id="notemsg"></span></div></div>') + '</section>'   // no composer on a shared sheet (#85: CSS alone hid it, and Ctrl+Enter still wrote)
    + '<section class="card"><div class="cardhead"><div class="chips" id="notefilters"></div></div><div class="notelist" id="notelist"><p class="muted" style="margin:0">{{sheet.notes.loadingNotes}}</p></div></section>';
}
// Before the page is drawn again (§13): what's typed on the Notes tab or as a table's code or name, and where the cursor is. Returns what puts it back.
function keepTyped(){
  noteSizes();
  const was = ['note-text', 'sesstitle', 'note-edit', 'note-sess', 'note-stitle', 'srcode', 'srname'].map(id => document.getElementById(id)).filter(x => x && (x.value !== x.defaultValue || x === document.activeElement))
    .map(x => ({ id: x.id, v: x.value, y: x.scrollTop, on: x === document.activeElement, a: x.selectionStart, b: x.selectionEnd }));   // (a number box has no selection: null)
  return () => was.forEach(w => { const x = document.getElementById(w.id); if (!x) return; x.value = w.v; x.scrollTop = w.y;
    if (w.on) { x.focus({ preventScroll: true }); if (w.a !== null) x.setSelectionRange(w.a, w.b); } });
}
// How high each note was drawn, by its id. A far note isn't laid out (app.css .nt), and a repaint makes new elements: with only
// the guess of 110 px for them, the note being read jumped away (review, 31 Dec).
const noteH = new Map();
function noteSizes(){ document.querySelectorAll('#notelist .nt[data-n]').forEach(x => { const h = x.getBoundingClientRect().height - 25; if (h > 0) noteH.set(x.dataset.n, Math.round(h * 100) / 100); }); }   // (25: .nt's own padding and line)
// Repaints the note list, filters and the where-it's-saved line. Notes still saving show "saving…".
// On the party log the DM's pinned entries come first, marked, and a DM's correction says so (#339). Notes by other
// characters (mine === false) can't be edited or deleted here; on a shared read-only
// sheet (VIEW) none can, so no Edit, Delete or tick buttons show (#314: the server refused them anyway).
function paintNotes(){
  const list = $('#notelist'); if (!list) return; paintSession();
  const w = $('#notewhere'); if (w) w.textContent = !notesReady ? '' : notesLocal ? '{{plain:sheet.notes.savedOnThisDevice}}' : notesOffline ? '{{plain:sheet.notes.reconnectingShowingYourLast}}' : noteScope === 'party' ? '{{plain:sheet.notes.sharedWithYourParty}}' : '{{plain:sheet.notes.privateToYouOn}}';
  const open = NOTES.filter(n=>n.kind==='todo' && !n.done).length;
  const f = (v,l) => '<button class="chip toggle '+(noteFilter===v?'on':'')+'" data-act="notefilter" data-f="'+v+'">'+l+'</button>';
  const fl = $('#notefilters'); if (fl) fl.innerHTML = f('all','{{sheet.notes.allCount n='+NOTES.length+'}}') + f('story','{{sheet.notes.story2}}') + f('todo','{{sheet.notes.toDo}}'+(open?' {{sheet.notes.openCount n='+open+'}}':''));
  if (!notesReady) return;
  const typed = editing && list.querySelector('[data-n="'+CSS.escape(editing)+'"] #note-edit') ? keepTyped() : null;   // (another note's save came back: the words being typed here stay)
  noteSizes();
  // the open note stays on the page, in its own place, when the list or the filter no longer has it (#1333)
  const open1 = editing && editNote && (NOTES.find(n => n.id === editing) || editNote);
  const shown = NOTES.filter(n => n !== open1 && (noteFilter==='all' || n.kind===noteFilter)).concat(open1 || [])
    .sort((a,b) => (noteScope==='party' ? (!!b.pinned - !!a.pinned) : 0) || (noteFilter==='todo' ? (a.done-b.done) : 0) || (b.at - a.at));   // the DM's pins first (#339)
  const gone = !!(editDraft && editDraft.gone);
  if (!shown.length) { list.innerHTML = '<p class="muted" style="margin:0">'+(NOTES.length ? '{{sheet.notes.nothingHereYet}}' : '{{sheet.notes.theLogIsEmpty name='+escName(FIRST_NAME)+'}}')+'</p>'; return; }
  list.innerHTML = shown.map(n => {
    const date = noteHead(n);
    const d = editDraft && editDraft.id === n.id ? editDraft : n;
    const body = editing === n.id
      ? '<textarea id="note-edit" rows="4">'+esc(d.text)+'</textarea>'+(d === editDraft ? '<p class="small editmsg" role="alert" style="margin:6px 0 0">'+(gone && !d.again ? '{{sheet.notes.goneMeanwhile}}' : '{{sheet.messages.couldnTSaveThat}}')+'</p>' : '')+'<div class="mode" style="margin-top:6px"><label class="small muted" for="note-sess">{{sheet.notes.session}}</label><input id="note-sess" class="sessin" type="number" inputmode="numeric" min="1" value="'+(+d.session||'')+'"><input id="note-stitle" class="sesstitle" type="text" maxlength="80" autocomplete="off" placeholder="{{attr:sheet.notes.sessionTitleHint}}" aria-label="{{attr:sheet.notes.sessionTitle}}" value="'+esc(d.stitle||'')+'"><span class="btnright"><button class="btn small" data-act="notecancel">{{sheet.notes.cancel}}</button><button class="btn small primary" data-act="notesave" data-id="'+esc(n.id)+'">'+(gone ? '{{sheet.notes.saveAsNew}}' : '{{sheet.notes.save}}')+' <span class="okmk" aria-hidden="true">✓</span></button></span></div>'
      : '<div class="ntext">'+esc(n.text)+'</div>';
    return '<article class="nt '+(n.kind==='todo'?'todo':'')+(n.done?' done':'')+(pendingIds.has(n.id)?' saving':'')+'" data-n="'+esc(n.id)+'"'+(noteH.has(n.id)?' style="contain-intrinsic-height:auto '+noteH.get(n.id)+'px"':'')+'>'
      + (gone && editing === n.id ? '<span class="storymark" aria-hidden="true"></span>' : n.kind==='todo' && VIEW ? '<button class="check" disabled tabindex="-1" aria-pressed="'+!!n.done+'" aria-label="'+(n.done?'{{attr:sheet.notes.markNotDone}}':'{{attr:sheet.notes.markDone}}')+'">'+(n.done?'✓':'')+'</button>' : n.kind==='todo' ? '<button class="check" data-act="notedone" data-id="'+esc(n.id)+'" aria-pressed="'+!!n.done+'" aria-label="'+(n.done?'{{attr:sheet.notes.markNotDone}}':'{{attr:sheet.notes.markDone}}')+'">'+(n.done?'✓':'')+'</button>' : '<span class="storymark" aria-hidden="true"></span>')
      + '<div class="nbody"><div class="nmeta"><span class="chip '+(n.kind==='todo'?'brass':'')+'">'+(n.kind==='todo'?'{{sheet.notes.toDo}}':'{{sheet.notes.story2}}')+'</span><span class="small muted">'+date+(pendingIds.has(n.id)?' {{sheet.notes.saving}}':'')+'</span>'
      + (n.by && noteScope === 'party' ? '<span class="small nby">'+esc(n.by)+'</span>' : '')
      // the campaign DM's marks on the party log (#339, POST /api/journal/party): pinned, and corrected by the DM
      + (noteScope === 'party' && n.pinned ? '<span class="chip brass npin">{{sheet.notes.pinnedByDm}}</span>' : '')
      + (noteScope === 'party' && n.dm_edit ? '<span class="small muted ndmedit">{{sheet.notes.editedByDm}}</span>' : '')
      + (VIEW || editing===n.id || (noteScope === 'party' && n.mine === false) ? '' : '<span class="nact"><button class="linkbtn" data-act="noteedit" data-id="'+esc(n.id)+'">{{sheet.notes.edit}}</button><button class="linkbtn" data-act="notedel" data-id="'+esc(n.id)+'">{{sheet.notes.delete}}</button></span>')
      + '</div>'+body+'</div></article>';
  }).join('');
  if (typed) typed();
}
// ids of notes still on their way to the db. Optimistic: the list updates instantly; the db saves in the background.
const pendingIds = new Set();
// Notes sub-tabs (web app, verified character in a campaign): "own" = this character's log, "party" = the shared party log
let noteScope = 'own';
// does this sheet have a party log? (web app, verified character in a campaign)
const PARTY_LOG = () => !!(window.SHEET.partyLog);
// db collection for the notes on show
const NOTE_COL = () => noteScope === 'party' ? 'partynotes' : 'notes';
// a note of the log that isn't on show, refused by the server: { k: its log, text }; back in the box when that log opens
let noteBack = null;
// a note half written, per log ({ own, party }): it waits while the other log or Rolls is open (#1263)
const noteDrafts = {};
// switches between My notes and Party log: redraws the panel and subscribes to the other collection
function setNoteScope(sc){
  if (sc === noteScope) return;
  editPark();
  const left = $('#note-text'); if (left) noteDrafts[noteScope] = left.value;
  noteScope = sc; NOTES = []; notesReady = false; editing = null; editDraft = null;
  const el = document.querySelector('[data-panel="notes"]'); if (el) { el.innerHTML = notesPanel(); markText(el); }
  if (sc === 'rolls') return;   // the Rolls list (§23) has its own feed
  paintNotes(); notesRetry = 0; notesOffline = false; if (DB) subscribeNotes(DB); editBack();
  const box = $('#note-text'); if (!box) return;
  box.value = noteDrafts[sc] || '';
  if (noteBack && noteBack.k === sc) { box.value = [noteBack.text, box.value].filter(Boolean).join('\n\n'); noteBack = null; noteMsg('{{plain:sheet.notes.couldnTSaveThat}}'); }
}
// Add, update, delete. Each changes NOTES first and rolls back if the db refuses (the error is rethrown for the
// caller's message). Without a db (notesLocal) they write to localStorage instead.
const notesStore = {
  async add(n){
    if (notesLocal) { NOTES.push(Object.assign({id:'n'+Date.now()}, n)); ls.set(NKEY, NOTES); paintNotes(); return; }
    const ref = DB.collection(NOTE_COL()).doc();            // id minted locally, so the note shows right away
    NOTES = NOTES.concat(Object.assign({id: ref.id}, n)); pendingIds.add(ref.id); paintNotes();
    try { await ref.set(n); } catch(e) { NOTES = NOTES.filter(x=>x.id!==ref.id); throw e; } finally { pendingIds.delete(ref.id); paintNotes(); }
  },
  async update(id, patch){
    const x = NOTES.find(n=>n.id===id); const before = x ? Object.assign({}, x) : null;
    if (x) NOTES = NOTES.map(n => n.id===id ? Object.assign({}, n, patch) : n);
    if (notesLocal) { ls.set(NKEY, NOTES); paintNotes(); return; }
    pendingIds.add(id); paintNotes();
    try { await DB.doc(NOTE_COL()+'/'+id).update(patch); } catch(e) { if (before) NOTES = NOTES.map(n => n.id===id ? before : n); throw e; } finally { pendingIds.delete(id); paintNotes(); }
  },
  async del(id){
    const before = NOTES; NOTES = NOTES.filter(n=>n.id!==id); paintNotes();
    if (notesLocal) { ls.set(NKEY, NOTES); return; }
    try { await DB.doc(NOTE_COL()+'/'+id).delete(); } catch(e) { NOTES = before; paintNotes(); throw e; }
  }
};
// status line under the composer
function noteMsg(t){ const m = $('#notemsg'); if (m) m.textContent = t; }
// Saves the composer's note to the page db (or this device without one). On failure the text goes back in the box.
// A viewer of a shared sheet can't add one by any path (the button, Ctrl+Enter, a script): the read-only note instead.
async function addNote(){
  if (VIEW) return viewNote();
  const k = noteScope, ta = $('#note-text'); const text = ta.value.trim(); if (!text) { ta.focus(); return; }
  const st = $('#sesstitle'); if (st) sessTitle = st.value;   // the title as typed; it stays for the next note of this session
  // "Added." goes after 1.5 s, unless a "Couldn't save" took its place meanwhile (that one stays)
  ta.value = ''; ta.blur(); noteMsg('{{plain:sheet.notes.added}}'); setTimeout(() => { const m = $('#notemsg'); if (m && m.textContent === '{{plain:sheet.notes.added}}') noteMsg(''); }, 1500);
  try { await notesStore.add(Object.assign({text, kind: noteKind, done: false, at: Date.now(), session: curSession()}, curTitle().trim() ? {stitle: curTitle().trim().slice(0, 80)} : {})); }
  catch(e){ if (noteScope !== k) { noteBack = { k, text }; return; }   // never in the other log's box: a private note could go to the party
    const box = $('#note-text'); if (box && !box.value) box.value = text;   // (looked up again: the page may be drawn anew meanwhile)
    noteMsg(e && e.code==='quota_exceeded' ? '{{plain:sheet.notes.notesAreFullDelete}}' : '{{plain:sheet.notes.couldnTSaveThat}}'); }
}
// A dropped connection must never blank the list: keep what's shown, fall back to the
// last copy cached on this device (NCACHE, own notes only), and quietly reconnect.
const NCACHE = PACK.id+'-notes-cache-' + DATA.id + STORE_SFX;
let notesOffline = false, notesRetry = 0, notesUnsub = null, notesSub = 0, notesRetryTimer = null;
// Live note updates from the db for the current scope (replaces any earlier subscription). On an error it shows the
// cached copy and retries with backoff (2 s, doubling, up to 30 s).
// Each subscription gets a number (notesSub): a callback from an older one is ignored. Without that, switching
// My notes → Party log while "My notes" was still loading filled the party list with your own notes, and an old
// subscription's error scheduled a second, extra resubscribe next to the current one.
function subscribeNotes(db){
  if (notesUnsub) { try { notesUnsub(); } catch(_){} notesUnsub = null; }
  clearTimeout(notesRetryTimer); notesRetryTimer = null;
  const mine = ++notesSub, live = () => mine === notesSub;
  notesUnsub = db.collection(NOTE_COL()).onSnapshot(snap => {
    if (!live()) return;
    notesRetry = 0; notesOffline = false;
    // store data wins, except for notes and edits still on their way
    const local = new Map(NOTES.filter(n => pendingIds.has(n.id)).map(n => [n.id, n]));
    const fromStore = snap.docs.map(d => local.get(d.id) || Object.assign({id: d.id}, d.data()));
    const ids = new Set(fromStore.map(n=>n.id));
    NOTES = fromStore.concat([...local.values()].filter(n => !ids.has(n.id)));
    if (noteScope === 'own' && !VIEW) ls.set(NCACHE, NOTES.filter(n => !pendingIds.has(n.id)));   // a shared sheet keeps nothing here (§3)
    if (noteScope === 'own' && !VIEW && (!snap.docs.length || ls.get(NKEY+'-retry'))) moveLocalNotes(db);
    notesReady = true; if (!editing || !$('#note-edit')) paintNotes();
  }, () => {
    if (!live()) return;
    notesOffline = true;
    if (!NOTES.length && noteScope === 'own') NOTES = ls.get(NCACHE) || [];   // the cache holds own notes only
    notesReady = true; if (!editing || !$('#note-edit')) paintNotes();
    const wait = Math.min(30000, 2000 * Math.pow(2, notesRetry++));
    notesRetryTimer = setTimeout(() => { if (live()) subscribeNotes(db); }, wait);
  });
}
// Notes written while this page had no db (an older version, or a sheet published without storage) live only on
// this device. The first time the db's log is empty, copy them up, so turning storage on never hides them. "Moved" is
// only marked once every note is saved (#314, review J4): a refused save keeps that note here, marked "-retry", and
// it is tried again on the next snapshot (or the next load) even though the log isn't empty any more; the ones that
// made it leave this device's list, so a retry never sends them twice, and notes the db already has (same time and
// text) are skipped. One move at a time (snapshots can come in a burst). Returns a promise (tests wait on it).
let movingNotes = null;
function moveLocalNotes(db){
  if (movingNotes) return movingNotes;
  const local = (ls.get(NKEY) || []).filter(n => n && typeof n.text === 'string');
  if (!local.length || ls.get(NKEY+'-moved')) return Promise.resolve();
  const have = new Set(NOTES.map(n => n.at + '|' + n.text));
  movingNotes = (async () => {
    const left = [];
    for (const n of local) {
      if (have.has(n.at + '|' + n.text)) continue;
      const o = {}; ['text','kind','done','at','session','stitle'].forEach(k => { if (k in n) o[k] = n[k]; });
      try { await db.collection('notes').doc().set(o); } catch(_) { left.push(n); }
    }
    if (left.length) { ls.set(NKEY, left); ls.set(NKEY+'-retry', 1); } else { ls.set(NKEY+'-moved', Date.now()); ls.del(NKEY+'-retry'); }
  })().finally(() => { movingNotes = null; });
  return movingNotes;
}
// ── Connecting the db ──────────────────────────────────────────────────────────────────────────────────────
// Connects the page db at startup: notes plus the shared play state. Without a db (window.claude.use missing or
// failing), notes stay on this device. Tracker updates from the db are merged into S when they belong to the same
// sync (stamp): fields this device changed and hasn't stored yet stay, the rest take the db's values (takeRemote).
// A shared sheet (VIEW) shows the db's copy as it is, and reloads when its owner synced.
async function bootStore(){
  // changes from before a full sync that couldn't go over (§3 carryOver); a sync made here starts over on purpose (§21 syncRemember)
  if (LEFT) { let own = null; try { own = JSON.parse(ss2.get(syncKey('before')) || 'null'); } catch (_) {}
    if (!own || own.at !== OLD.s.stamp) playToast('{{plain:sheet.sync.notCarried}}', 'status', 12000); }
  // show the cached copy straight away so the log never flashes empty
  const cached = ls.get(NCACHE); if (cached && cached.length && !NOTES.length) { NOTES = cached; notesReady = true; paintNotes(); }
  let db = null; try { db = window.claude && window.claude.use ? await window.claude.use('db') : null; } catch(_){}
  if (!db) { if (ACCT) ACCT.start(); notesLocal = true; NOTES = ls.get(NKEY) || []; if (!NOTES.length && cached) NOTES = cached; notesReady = true; paintNotes(); return; }
  DB = db;
  subscribeNotes(db);
  // the account's settings (#699, §3 ACCT) start once the stored record was read or couldn't be (offline): its older
  // version's settings are in PREF_OLD by then, for the account's one timed seed
  db.doc(PLAY_DOC).onSnapshot(snap => {
    if (ACCT) ACCT.start();
    if (!snap.exists) { if (!VIEW) save(); return; }   // nothing stored yet: this device's tracker becomes the stored one
    if (snap.metadata.hasPendingWrites) return;
    const r = snap.data();
    // a shared sheet whose owner synced since we opened it: reload to get the new character data (at most every 30 s)
    // (or brought in some parts: same stamp, a newer part, §3 newerPart)
    if (VIEW && (r.stamp !== DATA.syncedAt || newerPart(r.part))) { let last = 0; try { last = +sessionStorage.getItem('view-reload') || 0; } catch(_){}
      if (Date.now() - last > 30000) { try { sessionStorage.setItem('view-reload', Date.now()); if (r.stamp === DATA.syncedAt) sessionStorage.setItem(PART_KEY, String(r.part).slice(0, 40)); } catch(_){} return location.reload(); } }   // (the part claim is checked after the reload, §3 PART_CAP)
    // the stored copy is from an older sync than this page (another device still on the old data saved it, or it
    // was never replaced after a sync): this page's fresh tracker takes its place
    // (all but the Grow tab's plan, which outlives a sync: its newer entries are merged in first, §3 planTake)
    if (!VIEW && typeof r.stamp === 'string' && typeof DATA.syncedAt === 'string' && r.stamp < DATA.syncedAt) { planTake(r); growRemote(); save(); if (addedMoved() || fxMoved()) addedChanged(); return; }
    // the stored copy is from a later full sync (another device synced the whole character since this page loaded,
    // #312): reload to the new version now, not at this page's next save, which would throw that change away.
    // Not on a page opened from the device's offline copy (window.SHEET.fromCopy): its reloads are capped by the boot
    // (web/sheet-boot.js copy-reload), and each of the other device's saves would otherwise reload it every 30 s
    if (!VIEW && newerSync(r.stamp) && !(window.SHEET.fromCopy)) return syncedElsewhere();
    if (r.stamp !== DATA.syncedAt) return;
    // another device brought in some parts from D&D Beyond since this page loaded: reload to get them, as for a sync
    // (this device's unsent changes stay on it: same stamp, merged after the reload)
    if (newerPart(r.part)) return syncedElsewhere(r.part);
    if (PART_HOLD) return;   // on an old offline copy while the server is ahead: no merge until the reload (§3)
    // merge it in; when this device has something the db's copy lacks (changes made offline, or a write that
    // crossed another device's), send the merged tracker back
    if (takeRemote(r)) save();
  }, () => { if (ACCT) ACCT.start(); });
  paintRes();
}
// Takes in the db's tracker r (same sync as this page): merged with S field by field (mergeState, §3), so changes
// made here and not yet stored stay, and repaints what changed. A shared sheet just shows r.
// Returns true when the merged tracker differs from r, i.e. the db should get it back.
function takeRemote(r){
  if (!VIEW && r && typeof r === 'object') prefOld(r.pref, r.at);   // an older version's account settings, before they're dropped (#699, §3)
  r = normalizeState(JSON.parse(JSON.stringify(r)));
  if (VIEW) { if (!sameState(r, S)) { S = r; paintRemote(); } return false; }   // shown, never kept on this device (§3)
  stampChanges();   // anything changed here but not saved yet gets its time first
  seeTimes(r);
  const yielded = prefYield(r);   // settings nobody changed here give way to the stored copy's (§3)
  landed(r);   // a save of this device whose answer got lost is in r: count from it (§3, #1319)
  const next = mergeState(S, r, BASE), changed = !sameState(next, S);
  setBase(r);   // the db holds r: the next merge counts from it
  if (changed) { S = next; PREV = JSON.parse(JSON.stringify(S)); ls.set(SKEY, S); paintRemote(); }
  else if (yielded) { ls.set(SKEY, S); prefRemote(); }   // (only settings moved: onto this device)
  if (!sameState(unmarked(next), unmarked(r))) return true;
  // r has it all (a save that landed without an answer): nothing is unsent, unless another tab marked a change of its own
  if (dirtyAt() && dirtyAt() === DIRTY_OWN) allSent();
  return false;
}
// repaint after the tracker came in from another device
function paintRemote(){
  prefRemote();   // the player's settings changed elsewhere: onto this device, the page redrawn (#630, §3)
  if (addedMoved() || gearMoved() || fxMoved()) return addedChanged();   // items added, dropped or (un)equipped on another device, or their effects changed (#627)
  paintRes(); paintCoins(); paintVitals(); try { paintChanges(); } catch(_){}
  growRemote();   // the Grow tab's plan may have changed (§11b)
}
// Ctrl/⌘ + Enter in the composer adds the note
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && e.target && e.target.id === 'note-text') { e.preventDefault(); addNote(); }
});
