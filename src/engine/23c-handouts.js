/* ============================================================================
   §23c  HANDOUTS — what the DM shows the table, on your sheet (web app; #339, map mode gap 3; the board's side:
   web/board-handouts.js; server: server/pb_hooks/handouts.pb.js, server/board_handouts.go)
   Decided (Menno, 24 Nov 15:35): a handout goes to everyone seated and the tablet, and players reopen it from a
   Handouts list until the DM removes it. So at a table (§23's SR.table) this sheet listens to the table's handouts
   (window.SHEET.handouts, web/sheet-boot.js: the server's ping dt/handouts/<table>, then a read through the rule): one
   the DM shows (or shows again) while the sheet is open opens over it at once; ☰ → 📜 Handouts lists them all.
   Without a table (try-out, shared or copied sheets) nothing here runs. An uploaded picture's window has 🚩 Report
   (#934) unless this account is the table's DM: it closes the window and opens the report (web/feedback.js).
   Defines: HO, hoListen, hoMenuRow, hoOpen, hoList. Relies on: SR (§23), window.SHEET, esc, $ (§2), menuOpen and
   toggleMenu (§18). Called from srListen (§23) whenever the table changes.
   ============================================================================ */
var HO = { table: '', items: [], known: new Map(), first: true, unsub: null, box: null };
// the table this sheet rolls to changed (or the sheet just found it): listen to its handouts instead
function hoListen(){
  if (!HO) return;   // srListen ran before this section did (it can't, srBoot waits for the server; but cheap to be sure)
  const want = srActive() && window.SHEET.handouts ? SR.table.id : '';
  if (want === HO.table) return;
  if (HO.unsub) { try { HO.unsub(); } catch (_) {} HO.unsub = null; }
  HO.table = want; HO.items = []; HO.known = new Map(); HO.first = true;
  if (!want) return;
  HO.unsub = window.SHEET.handouts(want, list => {
    if (HO.table !== want) return;
    const fresh = HO.first ? [] : list.filter(h => !HO.known.has(h.id) || h.shown > HO.known.get(h.id));
    HO.known = new Map(list.map(h => [h.id, h.shown])); HO.items = list; HO.first = false;
    // the one on screen was removed: close it; the list window follows the new list
    if (HO.box && HO.box.dataset.id && !list.some(h => h.id === HO.box.dataset.id)) hoClose();
    else if (HO.box && HO.box.dataset.list) hoList();
    if (menuOpen) { const r = $('#homenu'); if (r) r.outerHTML = hoMenuRow(); }
    if (fresh.length) hoOpen(fresh.sort((a, b) => b.shown - a.shown)[0].id);
  });
}
// ☰ → 📜 Handouts (n): only at a table that has some
function hoMenuRow(){
  if (!HO || !HO.table || !HO.items.length) return '<span id="homenu" hidden></span>';
  return '<div id="homenu"><div style="height:8px"></div><button class="menulink" data-ho="list"><span class="mico" aria-hidden="true">📜</span><span class="dst"><b>{{sheet.handouts.menu n='+HO.items.length+'}}</b><span>{{sheet.handouts.menuSub}}</span></span></button></div>';
}
const hoName = h => h.title ? esc(h.title) : h.kind === 'note' ? esc(String(h.note).split('\n')[0].slice(0, 60)) : '{{sheet.handouts.picture}}';
// one window at a time: the list or one handout
function hoShell(){
  if (HO.box) return HO.box;
  const wrap = document.createElement('div');
  wrap.className = 'modal homodal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
  wrap._done = modalKeys(wrap, () => hoClose());   // Escape, Tab stays inside; _done puts the focus back
  wrap.addEventListener('click', e => { const b = e.target.closest('[data-ho]');
    if (e.target === wrap || (b && b.dataset.ho === 'close')) hoClose();
    else if (b && b.dataset.ho === 'open') hoOpen(b.dataset.id);
    else if (b && b.dataset.ho === 'back') hoList();
    else if (b && b.dataset.ho === 'report') { const h = HO.items.find(x => x.id === b.dataset.id); hoClose(); if (h) window.openFeedback('report', { ref: 'handout:' + h.id, label: h.title || '{{plain:sheet.handouts.picture}}' }); } });
  document.body.appendChild(wrap); HO.box = wrap;
  return wrap;
}
function hoClose(){ if (!HO.box) return; const w = HO.box; HO.box = null; w.remove(); w._done(); }
function hoList(){
  const w = hoShell(); w.dataset.list = '1'; delete w.dataset.id; w.setAttribute('aria-label', '{{plain:sheet.handouts.title}}');
  w.innerHTML = '<div class="mbox hobox"><h3>{{sheet.handouts.title}}</h3>'
    + (HO.items.length ? '<ul class="holist">' + HO.items.map(h => '<li><button class="btn hoopen" data-ho="open" data-id="'+esc(h.id)+'"><span class="emo" aria-hidden="true">'+(h.kind === 'note' ? '📜' : h.kind === 'art' ? '🎨' : '🖼️')+'</span><span class="honame">'+hoName(h)+'</span></button></li>').join('') + '</ul>'
      : '<p>{{sheet.handouts.none}}</p>')
    + '<div class="mbtns"><button class="btn primary" data-ho="close">{{sheet.handouts.close}}</button></div></div>';
  const f = w.querySelector('.hoopen, [data-ho="close"]'); if (f) f.focus({ preventScroll: true });
}
async function hoOpen(id){
  const h = HO.items.find(x => x.id === id); if (!h) return;
  const w = hoShell(); delete w.dataset.list; w.dataset.id = id;
  w.setAttribute('aria-label', h.title || '{{plain:sheet.handouts.handout}}');
  w.innerHTML = '<div class="mbox hobox hoview">' + (h.title ? '<h3 class="hotitle">'+esc(h.title)+'</h3>' : '')
    + (h.kind === 'note' ? '<p class="hotext">'+esc(h.note)+'</p>' : '<div class="hopic"><img id="hoimg" alt="'+esc(h.title || '{{plain:sheet.handouts.picture}}')+'"></div>'
      + (h.note ? '<p class="holine">'+esc(h.note)+'</p>' : ''))   // a picture's line (#695: an NPC's public line)
    + '<div class="mbtns">' + (h.kind === 'image' && !(SR.table && SR.table.dm) && window.openFeedback ? '<button class="btn" data-ho="report" data-id="'+esc(h.id)+'"><span aria-hidden="true">🚩</span> {{board.handouts.report}}</button>' : '')
    + (HO.items.length > 1 ? '<button class="btn" data-ho="back">{{sheet.handouts.all}}</button>' : '') + '<button class="btn primary" data-ho="close">{{sheet.handouts.close}}</button></div></div>';
  w.querySelector('[data-ho="close"]').focus({ preventScroll: true });
  if (h.kind === 'note') return;
  try { const u = await window.SHEET.handoutPic(h, Math.min(innerWidth, innerHeight) >= 700), img = $('#hoimg'); if (img && HO.box && HO.box.dataset.id === id) img.src = u; }
  catch (_) { const img = $('#hoimg'); if (img) img.outerHTML = '<p>{{sheet.handouts.picFailed}}</p>'; }
}
// the menu row opens the list (the menu closes first)
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#menubox [data-ho="list"]'); if (!b) return;
  if (menuOpen) toggleMenu(); hoList(); });
