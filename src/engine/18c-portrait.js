// ── §18c Own portrait (#83) ─────────────────────────────────────────────────────────────────────
// ☰ → Customise → Portrait (web app, your own sheet only): upload a picture for this character in place of its
// D&D Beyond portrait, replace it, or go back to the D&D Beyond one (which deletes the upload). The crest and the
// character lists then show it to everyone who can see the sheet. The picture comes in through the one uploader
// (web/uploader.js, #294: pick, drag, paste, camera; it refuses what isn't a picture or can't be read), is framed
// (picFramed, #704) and goes up through web/sheet-boot.js (SHEET.setPortrait; dropPortrait) to server/portrait.go
// (crops it square, 512 × 512 px, a fresh JPEG with no metadata). No storage line: portraits don't count (#294 D2).
// After a change the sheet reloads like the crest's own reload (§20 "reload": the tracker is saved first), so the
// crest, the lists and the menu all show the new picture.
// Defines: PIC (busy flag, the last message, the uploader zone), portraitRow (the ☰ row, §18), picFramed (the framing
//   step, #704), picAct (§20 data-act "pic").
// Uses: AVATAR, ddbImg, DATA, esc, VIEW (§2); paintMenu (§18); confirmBox (§17); DB, remoteTimer, pushing,
//   pushPlay (§3); loadScript, withV (web/sheet-boot.js). Styles: "Own portrait" in src/app.css, .upzone in src/theme.css.
const PIC = { busy: false, msg: '', zone: null, load: null };
// The row: closed it says which picture is in use; open, a preview, Use D&D Beyond’s (with an own picture) and the zone.
function portraitRow(open, chev){
  const S = window.SHEET; if (!S.setPortrait || VIEW) return '';
  const own = !!S.portrait, src = own ? S.portrait : AVATAR;
  const sub = own ? '{{menu.portrait.subOwn}}' : src ? '{{menu.portrait.subDdb}}' : '{{menu.portrait.subNone}}';
  const row = '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="portrait" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">👤</span>'
    + '<span class="dst"><b>{{menu.portrait.title}}</b><span>'+sub+'</span></span>'+(chev ? chev(!!open) : '')+'</button>';
  if (!open) return row;
  const dis = PIC.busy ? ' disabled aria-busy="true"' : '';
  queueMicrotask(picZone);   // (paintMenu writes the HTML first; then the zone goes into its place)
  return row + '<div class="msub picpick"><div class="sndslot picslot">'
    + '<span class="picprev'+(src ? ' pic' : '')+'" aria-hidden="true"><span>'+esc(INITIALS)+'</span>'+(src ? '<img src="'+esc(src)+'" alt="" decoding="async" referrerpolicy="no-referrer">' : '')+'</span>'
    + '<div class="sndbtns">'+(own ? '<button type="button" class="btn small" data-act="pic" data-do="ddb"'+dis+'>{{menu.portrait.useDdb}}</button>' : '')+'</div>'
    + '<div data-piczone style="grid-column:1/-1"></div>'
    + (PIC.msg ? '<p class="sndmsg small" role="status">'+esc(PIC.msg)+'</p>' : '')+'</div>'
    + '<p class="small muted sndnote">{{menu.portrait.note}}</p></div>';
}
// The uploader zone (#294), made once on first open (web/uploader.js is fetched then) and moved into each repaint, so
// a picture on its way keeps its busy state and message. Profile 'campaign' (the whole picture, up to 1600 px), so
// the framing step can choose any part of it. No pb: portraits don't count toward storage (#294 D2), so a refusal never
// reads as "storage full".
function picZone(){
  const at = document.querySelector('#menubox [data-piczone]'); if (!at) return;
  if (PIC.zone) { at.appendChild(PIC.zone); return; }
  if (PIC.load) return;   // (on its way, or it failed: back online, the next paint tries again)
  PIC.load = (window.Uploader ? Promise.resolve() : window.loadScript(window.withV('/uploader.js'))).then(() => {
    PIC.zone = window.Uploader.zone({ profile: 'campaign', send: picSend, done: picDone });
  }, () => { PIC.msg = '{{plain:menu.portrait.failed}}';
    addEventListener('online', () => { PIC.load = null; PIC.msg = ''; if (menuOpen && menuView === 'portrait') paintMenu(); }, { once: true }); }).then(() => { if (menuOpen && menuView === 'portrait') paintMenu(); });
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
// The zone's send: framed first (Cancel → null: nothing sent), then up; a failure is thrown as it came, for the zone
// to say. Done: the reload, or after Cancel the focus back on Choose (once the zone has turned its buttons back on).
async function picSend(blob){
  const file = await picFramed(blob); if (!file) return null;
  PIC.busy = true;
  try { await window.SHEET.setPortrait(file); return true; } catch (e) { PIC.busy = false; throw e; }
}
function picDone(r){
  if (r) { PIC.msg = '{{plain:menu.portrait.saved}}'; paintMenu(); picReload(); return; }
  queueMicrotask(() => { const b = PIC.zone.querySelector('[data-up="pick"]'); if (b) b.focus(); });
}
// The row's button (§20): ddb (back to the D&D Beyond portrait, after a yes)
async function picAct(ds){
  if (PIC.busy || (PIC.zone && PIC.zone.hasAttribute('aria-busy'))) return;
  if (ds.do === 'ddb') {
    if (!await confirmBox('{{menu.portrait.dropTitle}}', '{{menu.portrait.dropBody}}', '{{menu.portrait.dropOk}}', true)) return;
    PIC.busy = true; PIC.msg = ''; paintMenu();
    try { await window.SHEET.dropPortrait(); picReload(); }
    catch(e) { PIC.busy = false; PIC.msg = (e && e.message) || '{{plain:menu.portrait.failed}}'; paintMenu(); }
  }
}
