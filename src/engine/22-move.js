/* ============================================================================
   §22 MOVE — take a claude.ai sheet's tracker and notes over to the web app
   claude.ai sheet: ☰ → Sync → 📦 Move to the web app gives a code (plain JSON with a marker in front).
   Web app, own sheet of the same character: ☰ → Sync → 📥 Bring over from claude.ai takes it. Nothing is sent
   anywhere in between: the player copies and pastes. The server checks what's saved like any other save.
   Defines: MOVE_TAG, MOVE_MAX, NOTE_FIELDS, noteOnly, moveCode, readMoveCode, moveOut, copyText, moveIn, moveReplace.
   Uses: S, save, normalizeState, takeRemote, PLAY_DOC, VIEW, DB (§03), addSet (§11), NOTES, noteScope, pendingIds, NCACHE, confirmBox (§17),
   setMsg (§15), addedChanged (§11), render (§13), ADDED, addedMoved, gearMoved, DATA, ls, esc (§02).
   Only called from taps (§20), after start-up (§99).
   ============================================================================ */
const MOVE_TAG = 'SHEETMOVE1 ', MOVE_MAX = 2000000;   // marker + version; the biggest code accepted (characters)
const NOTE_FIELDS = ['text', 'kind', 'done', 'at', 'session', 'stitle'];   // the note fields that travel
// A copy of a note with only NOTE_FIELDS (no id, author or anything else).
const noteOnly = n => { const o = {}; NOTE_FIELDS.forEach(k => { if (n && k in n) o[k] = n[k]; }); if (o.stitle != null) o.stitle = String(o.stitle).slice(0, 80); return o; };   // (a title over the server's 80 would get the note refused)

// ── claude.ai side: the code ───────────────────────────────────────────────────────────────────────────────
// The code: MOVE_TAG + JSON of the character's id, name and last sync, the tracker as it is now, and the character's
// own notes (not the party log). Notes still saving are left out; while the party log shows, the cached own notes go.
function moveCode(){
  const notes = noteScope === 'own' ? NOTES.filter(n => !pendingIds.has(n.id)).map(noteOnly) : (ls.get(NCACHE) || []).map(noteOnly);
  return MOVE_TAG + JSON.stringify({ ddb: DATA.id, name: DATA.name, syncedAt: DATA.syncedAt, at: Date.now(), state: S, notes });
}

// Check a pasted code: { ok: true, data } or { ok: false, why } with why in words for the player (HTML-safe).
// Refuses empty, oversized, untagged, cut-short or incomplete codes, and codes for another character.
function readMoveCode(text){
  const t = String(text || '').trim();
  if (!t) return { ok: false, why: '{{menu.move.pasteTheCodeFirst}}' };
  if (t.length > MOVE_MAX) return { ok: false, why: '{{menu.move.thatCodeIsToo}}' };
  if (t.indexOf(MOVE_TAG) !== 0) return { ok: false, why: '{{menu.move.thatIsnTA}}' };
  let d; try { d = JSON.parse(t.slice(MOVE_TAG.length)); } catch (_) { return { ok: false, why: '{{menu.move.theCodeIsCut}}' }; }
  if (!d || typeof d !== 'object' || !d.state || typeof d.state !== 'object' || !Array.isArray(d.notes)) return { ok: false, why: '{{menu.move.theCodeIsIncomplete}}' };
  if (+d.ddb !== +DATA.id) return { ok: false, why: '{{menu.move.thisCodeIsFor code=' + esc(d.name || '{{plain:menu.move.anotherCharacter}}') + ' sheet=' + esc(DATA.name) + '}}' };
  return { ok: true, data: d };
}

// claude.ai: 📦 Move. Show the code in a dialog; its button copies it (or press and hold the code to copy by hand).
async function moveOut(){
  const code = moveCode(), n = noteScope === 'own' ? NOTES.length : 0;
  const ok = await confirmBox('{{menu.move.moveToTheWeb}}',
    '<p>' + (n === 1 ? '{{menu.move.holdsOne n=' + n + ' name=' + esc(DATA.name) + '}}' : '{{menu.move.holdsMany n=' + n + ' name=' + esc(DATA.name) + '}}') + '</p>'
      + '<textarea class="movecode" readonly rows="4" aria-label="{{attr:menu.move.movingCode}}">' + esc(code) + '</textarea>', '{{menu.move.copyCode}}', false);
  if (!ok) return;
  const copied = await copyText(code);
  setMsg(copied ? '{{menu.move.codeCopiedPasteIt}}' : '{{menu.move.couldnTCopyBy}}');
}
// Copy text to the clipboard, with the old execCommand fallback (some embedded views block the clipboard API).
// Resolves true when it worked.
async function copyText(t){
  try { await navigator.clipboard.writeText(t); return true; } catch (_) {}
  try { const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok; } catch (_) { return false; }
}

// The tracker st replaces this one. The added items merge item by item (§2 S.addm), so an item this tracker has
// and st doesn't would come back from another device in the next merge: each gets a tombstone, so "replace" stays
// replace. (Tombstones this tracker already has stay too.) The caller saves.
function moveReplace(st){
  const was = S.addm || {};
  S = normalizeState(st);
  const ch = {}; Object.keys(was).forEach(id => { if (!(id in S.addm)) { if (was[id] && was[id].inv) ch[id] = null; else S.addm[id] = was[id]; } });
  addSet(ch);
}
// ── Web app side: bringing it in ───────────────────────────────────────────────────────────────────────────
// 📥 Bring over: paste, check, confirm, then the tracker is replaced and the notes are added (skipping ones already
// here, matched on time + text). The tracker takes this copy's sync stamp, so it isn't reset as out of date.
// Needs the stored tracker (DB) and your own sheet, not a shared view.
async function moveIn(){
  if (VIEW || !DB) return setMsg('{{menu.move.openYourOwnCopy}}');
  let pasted = '';
  const go = await confirmBox('{{menu.move.bringOverFromClaude}}',
    '<p>{{menu.move.onTheClaudeAi}}</p>'
      + '<textarea class="movecode" id="movepaste" rows="4" placeholder="SHEETMOVE1 {…}" aria-label="{{attr:menu.move.pasteTheMovingCode}}"></textarea>',
    '{{menu.move.next}} <span aria-hidden="true">→</span>', false, w => { pasted = w.querySelector('#movepaste').value; });
  if (!go) return;
  const r = readMoveCode(pasted);
  if (!r.ok) return setMsg(r.why);
  const d = r.data, have = new Set(NOTES.map(n => n.at + '|' + n.text)), add = d.notes.map(noteOnly).filter(n => typeof n.text === 'string' && !have.has(n.at + '|' + n.text));
  const drift = d.syncedAt !== DATA.syncedAt;
  if (!await confirmBox('{{menu.move.replaceThisTracker}}', '<p>' + (add.length === 1 ? '{{menu.move.replaceOne n=' + add.length + '}}' : '{{menu.move.replaceMany n=' + add.length + '}}') + '</p>'
      + (drift ? '<p class="small">{{menu.move.theTwoCopiesWere}}</p>' : ''), '{{menu.move.bringItOver}}', true)) return;
  // this copy's sync is the reset point now; and its sync of some parts (§21 partAt): the other sheet's means nothing
  // here and would make every device reload for a version this server never has (review, 4 Nov)
  const st = JSON.parse(JSON.stringify(d.state)); st.stamp = DATA.syncedAt; st.part = DATA.partAt || '';
  // (the stored tracker first, so the added items other devices saved are known here and replaced too: moveReplace)
  try { const snap = DB.doc(PLAY_DOC).get ? await DB.doc(PLAY_DOC).get() : null, r = snap && snap.exists ? snap.data() : null;
    if (r && r.stamp === DATA.syncedAt) takeRemote(r); } catch (_) { /* offline: this device's own list is replaced */ }
  moveReplace(st); save();
  // each note saved on its own; a refused one is counted and said, never reported as brought (#314, review J4).
  // Pasting the same code again brings only the ones still missing (matched on time + text above).
  let failed = 0;
  for (const n of add) { try { await DB.collection('notes').doc().set(n); } catch (_) { failed++; } }
  if (addedMoved() || gearMoved()) addedChanged(); else render();
  const ok = add.length - failed;
  setMsg((ok === 1 ? '{{menu.move.broughtOne n=' + ok + '}}' : ok ? '{{menu.move.broughtMany n=' + ok + '}}' : '{{menu.move.broughtNone}}')
    + (failed ? ' ' + (failed === 1 ? '{{menu.move.noteFailedOne n=' + failed + '}}' : '{{menu.move.noteFailedMany n=' + failed + '}}') : ''));
}
