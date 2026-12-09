// ── §18c Own portrait (#83) ─────────────────────────────────────────────────────────────────────
// ☰ → Customise → Portrait (web app, your own sheet only): upload a picture for this character in place of its
// D&D Beyond portrait, replace it, or go back to the D&D Beyond one (which deletes the upload). The crest and the
// character lists then show it to everyone who can see the sheet. The work is done elsewhere: web/sheet-boot.js
// (SHEET.portrait: the picture's address with a short-lived file token; setPortrait shrinks a photo in the browser
// and sends it; dropPortrait) and server/portrait.go (crops it square, 512 × 512 px, a fresh JPEG with no metadata).
// After a change the sheet reloads like the crest's own reload (§20 "reload": the tracker is saved first), so the
// crest, the lists and the menu all show the new picture.
// Defines: PIC (busy flag and the last message), portraitRow (the ☰ row, §18), picFramed (the framing step, #704),
//   picAct (§20 data-act "pic").
// Uses: AVATAR, ddbImg, DATA, esc, VIEW (§2); paintMenu (§18); confirmBox (§17); DB, remoteTimer, pushing,
//   pushPlay (§3); loadScript, withV (web/sheet-boot.js). Styles: "Own portrait" in src/app.css.
const PIC = { busy: false, framing: false, msg: '' };
// The row: closed it says which picture is in use; open, a preview and the buttons (primary on the right).
function portraitRow(open, chev){
  const S = window.SHEET; if (!S.setPortrait || VIEW) return '';
  const own = !!S.portrait, src = own ? S.portrait : AVATAR;
  const sub = own ? '{{menu.portrait.subOwn}}' : src ? '{{menu.portrait.subDdb}}' : '{{menu.portrait.subNone}}';
  const row = '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="portrait" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">👤</span>'
    + '<span class="dst"><b>{{menu.portrait.title}}</b><span>'+sub+'</span></span>'+(chev ? chev(!!open) : '')+'</button>';
  if (!open) return row;
  const dis = PIC.busy ? ' disabled aria-busy="true"' : '';
  return row + '<div class="msub picpick"><div class="sndslot picslot">'
    + '<span class="picprev'+(src ? ' pic' : '')+'" aria-hidden="true"><span>'+esc(INITIALS)+'</span>'+(src ? '<img src="'+esc(src)+'" alt="" decoding="async" referrerpolicy="no-referrer">' : '')+'</span>'
    + '<div class="sndbtns">'+(own ? '<button type="button" class="btn small" data-act="pic" data-do="ddb"'+dis+'>{{menu.portrait.useDdb}}</button>' : '')
    + '<button type="button" class="btn small primary" data-act="pic" data-do="pick"'+dis+'>'+(own ? '{{menu.portrait.replace}}' : '{{menu.portrait.upload}}')+'</button>'
    + '<input type="file" hidden data-picfile accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" aria-label="{{attr:menu.portrait.pickFile}}"></div>'
    + (PIC.msg ? '<p class="sndmsg small" role="status">'+esc(PIC.msg)+'</p>' : '')+'</div>'
    + '<p class="small muted sndnote">{{menu.portrait.note}}</p></div>';
}
// Reload once the tracker is saved (as §20 "reload" does), so the new picture shows everywhere.
function picReload(){
  // the menu comes back open at Portrait with a confirmation (#198 item 2: it closed with no word)
  const go = () => { try { sessionStorage.setItem('dt-saved', '{{plain:menu.portrait.savedToast}}'); } catch (_) {} menuAfterReload(); try { location.reload(); } catch(_) { paintMenu(); } };
  if (DB && (remoteTimer || pushing)) pushPlay().then(go, go); else go();
}
// The framing step (#704, Menno: "also players' own tokens"): the picked picture opens in web/token-frame.js (#694,
// as the DM's enemy and NPC pictures do): drag and zoom it inside the round token, then only the framed square goes
// up, through the same route as before (nothing new stored). It's the board token and the crest, so the face lands in
// both. The script and its styles (web/bg-remove.css .tf*) are fetched on first use; if they can't load (offline,
// blocked) the file goes up as it is. Cancel → null: nothing sent.
let picFrameLoad = null;
function picFramed(file){
  if (!window.TokenFrame && !picFrameLoad) picFrameLoad = typeof window.loadScript !== 'function' ? Promise.resolve() : (() => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = window.withV('/bg-remove.css'); document.head.appendChild(l);
    return window.loadScript(window.withV('/token-frame.js')).catch(() => { picFrameLoad = null; l.remove(); });
  })();
  return Promise.resolve(picFrameLoad).then(() => window.TokenFrame ? window.TokenFrame.frame(file) : file);
}
// Sends a picked file (framed first); a refusal (too big, not a picture, offline) is said under the buttons.
async function picUpload(file){
  if (PIC.busy || PIC.framing || !window.SHEET.setPortrait) return;
  PIC.framing = true;   // (a second pick while the framing script is still loading opens no second framing window)
  try { file = await picFramed(file); } finally { PIC.framing = false; }
  if (!file || PIC.busy) { const b = document.querySelector('#menubox [data-act="pic"][data-do="pick"]'); if (b) b.focus(); return; }   // Cancel: nothing sent, the focus back on the button
  PIC.busy = true; PIC.msg = '{{plain:menu.portrait.sending}}'; paintMenu();
  try { await window.SHEET.setPortrait(file); PIC.msg = '{{plain:menu.portrait.saved}}'; paintMenu(); picReload(); }
  catch(e) { PIC.busy = false; PIC.msg = (e && e.message) || '{{plain:menu.portrait.failed}}'; paintMenu(); }
}
// The row's buttons (§20): pick (choose a file), ddb (back to the D&D Beyond portrait, after a yes)
async function picAct(ds){
  if (PIC.busy) return;
  if (ds.do === 'pick') { PIC.msg = ''; const i = document.querySelector('#menubox input[data-picfile]'); if (i) i.click(); return; }
  if (ds.do === 'ddb') {
    if (!await confirmBox('{{menu.portrait.dropTitle}}', '{{menu.portrait.dropBody}}', '{{menu.portrait.dropOk}}', true)) return;
    PIC.busy = true; PIC.msg = ''; paintMenu();
    try { await window.SHEET.dropPortrait(); picReload(); }
    catch(e) { PIC.busy = false; PIC.msg = (e && e.message) || '{{plain:menu.portrait.failed}}'; paintMenu(); }
  }
}
document.addEventListener('change', e => { const t = e.target; if (!t || !t.matches || !t.matches('input[data-picfile]')) return;
  const f = t.files && t.files[0]; t.value = ''; if (f) picUpload(f); });
