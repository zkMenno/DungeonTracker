// Web app: handouts on the map-mode board (#339, map mode gap 3; the project doc claude/map-mode-parity.md, "The four
// gaps"; server: server/pb_hooks/handouts.pb.js and server/board_handouts.go; data: board_handouts).
// Decided (Menno, 24 Nov 15:35): a handout goes to everyone seated and the table's tablet, and players reopen it from a
// Handouts list until the DM removes it.
// What it does: a 📜 Handouts button in the board's bar opens a panel with the table's handouts (newest shown first);
// a tap opens one full screen. The DM also shows a new one there: a short note, an uploaded picture, or a picture from
// the art library, and per handout Show again and Remove. When the DM shows one, every open board of the table (the
// tablet too) and every seated sheet (src/engine/23c-handouts.js) opens it within a second: the server pings
// dt/handouts/<table> (no content: server/live_pings.go) and this page reads the list again through its read rule.
// It is its own file so the board (web/board.js) only mounts it: BoardHandouts.mount({tid, pb, toast, isDm, tablet, busy, fileToken}),
// after the board has read its table. Nothing here moves on the map, so the board's frame rate (#265) is untouched:
// the panel and the viewer are plain DOM over the stage, drawn only when they open or the list changes.
// Pictures: an upload's files are protected (a file token, as the maps); an art-library picture comes from
// GET /api/art/<pack>/<monster>, which needs the sign-in header, so it's fetched and shown as a data: address (the CSP
// allows no blob: pictures), kept while the page is open. Phones get the
// 1,024 px copy, bigger screens the 2,048 px one. Texts: src/text/board.json "handouts".
// 🚩 Report (#934, Menno 17 Dec): an uploaded picture in the viewer has Report for everyone but the DM who put it up and
// the tablet or spectator link; it closes the viewer and opens the feedback dialog as a report (web/feedback.js).
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const SMALL = Math.max(screen.width, screen.height) < 1100;
  // storage as people say it: "340 KB", "2.4 MB", "100 MB"
  const MB = n => !n ? '0 KB' : n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace(/\.0$/, '') + ' MB';
  const KIND = { image: '🖼️', art: '🎨', note: '📜' };
  let o = null;   // the mount's options
  const st = { items: [], known: new Map(), first: true, open: false, view: '', busy: false, lib: null, libOpen: false, ask: '', info: null, blobs: new Map(), msg: '',
    title: '', note: '' };   // the DM's typed title and note: kept here, so a redraw of the panel (the library opening, a ping) never wipes them

  // ── Reading the list ───────────────────────────────────────────────────────────────
  let loading = false, again = false, timer = null;
  async function load() {
    if (loading) { again = true; return; }
    loading = true;
    try {
      const list = await o.pb.collection('board_handouts').getFullList({ filter: o.pb.filter('table = {:t}', { t: o.tid }), sort: '-shown', requestKey: null });
      const fresh = st.first ? [] : list.filter(h => !st.known.has(h.id) || h.shown > st.known.get(h.id));
      st.known = new Map(list.map(h => [h.id, h.shown]));
      st.items = list; st.first = false;
      if (st.view && !list.some(h => h.id === st.view)) closeView();   // the DM removed the one on screen
      paintBtn(); if (st.open) paintPanel();
      // the newest one shown since the last read opens on its own, on every screen but the DM's (who just showed it:
      // a toast says so, and the panel stays where it was)
      if (fresh.length && !o.isDm()) { const id = fresh.sort((a, b) => b.shown - a.shown)[0].id; whenFree(() => openView(id)); }
    } catch (_) { /* offline or a refused read: the list stays as it was; the next ping or reconnect reads again */ }
    loading = false;
    if (again) { again = false; load(); }
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(load, 120); };
  addEventListener('dt-recheck', () => { if (o) load(); });   // a handout without an answer (sw-register.js onceSend)
  // a handout that opens by itself waits while a finger (or the mouse) is still moving something on the board
  // (o.busy: a token, the map, a pinch, a line being drawn), then opens as it's let go (#394: it opened over the drag
  // and the token stayed lifted under it). Only the newest waits.
  // run: opens it (a chest on the map waits here too, #944, web/board-cards.js)
  let waiting = null;
  function whenFree(run) {
    if (!o.busy || !o.busy()) { waiting = null; run(); return; }
    const first = !waiting; waiting = run; if (!first) return;
    const go = () => setTimeout(() => { if (!waiting || (o.busy && o.busy())) return;
      removeEventListener('pointerup', go, true); removeEventListener('pointercancel', go, true);
      const w = waiting; waiting = null; w(); }, 0);
    addEventListener('pointerup', go, true); addEventListener('pointercancel', go, true);
  }

  // ── The bar button and the panel ───────────────────────────────────────────────────────
  function paintBtn() {
    const b = $('#bhobtn'); if (!b) return;
    const n = st.items.length;
    b.querySelector('.bhocount').textContent = n ? String(n) : '';
    b.setAttribute('aria-label', n ? '{{plain:board.handouts.buttonN n=' + n + '}}' : '{{plain:board.handouts.button}}');
    b.setAttribute('aria-pressed', String(st.open));
  }
  function row(h) {
    const name = h.title ? esc(h.title) : h.kind === 'note' ? esc(String(h.note).split('\n')[0].slice(0, 60)) : '{{board.handouts.picture}}';
    const dm = o.isDm() ? '<span class="bhoacts">'
      + '<button type="button" class="btn small" data-ho="show" data-id="' + esc(h.id) + '">{{board.handouts.showAgain}}</button>'
      + (st.ask === h.id ? '<button type="button" class="btn small danger" data-ho="remove" data-id="' + esc(h.id) + '">{{board.handouts.removeSure}}</button>'
        : '<button type="button" class="btn small" data-ho="ask" data-id="' + esc(h.id) + '">{{board.handouts.remove}}</button>') + '</span>' : '';
    return '<li class="bhorow"><button type="button" class="bhoopen" data-ho="open" data-id="' + esc(h.id) + '"><span class="emo" aria-hidden="true">' + (KIND[h.kind] || '📜') + '</span><span class="bhoname">' + name + '</span></button>' + dm + '</li>';
  }
  function paintPanel() {
    const p = $('#bhopanel'); if (!p) return;
    const f = document.activeElement, fid = f && p.contains(f) && f.id; let sel = null; if (fid) try { sel = [f.selectionStart, f.selectionEnd]; } catch (_) {}
    const dm = o.isDm(), I = st.info;
    const list = st.items.length ? '<ul class="bholist">' + st.items.map(row).join('') + '</ul>'
      : '<p class="small muted">' + (dm ? '{{board.handouts.emptyDm}}' : '{{board.handouts.empty}}') + '</p>';
    const add = !dm ? '' : '<div class="bhoadd"><h3 class="bhoh">{{board.handouts.newTitle}}</h3>'
      + '<label class="bholab"><span class="small muted">{{board.handouts.titleLabel}}</span><input id="bhotitle" maxlength="80" autocomplete="off" enterkeyhint="next" value="' + esc(st.title) + '"></label>'
      + '<label class="bholab"><span class="small muted">{{board.handouts.noteLabel}}</span><textarea id="bhonote" maxlength="1000" rows="3">' + esc(st.note) + '</textarea></label>'
      + '<div class="bhorowbtns"><button type="button" class="btn small" data-ho="pick"' + (st.busy ? ' disabled' : '') + '>{{board.handouts.upload}}</button>'
      + '<button type="button" class="btn small" data-ho="lib" aria-expanded="' + st.libOpen + '"' + (st.busy ? ' disabled' : '') + '>{{board.handouts.library}}</button>'
      + '<button type="button" class="btn small primary" data-ho="note"' + (st.busy ? ' disabled' : '') + '>{{board.handouts.showNote}}</button></div>'
      + (st.libOpen ? libHtml() : '')
      + (I ? '<p class="small muted bhoquota">{{plain:board.handouts.storage used=' + MB(I.used) + ' quota=' + MB(I.quota) + ' n=' + I.n + ' max=' + I.max + '}}</p>' : '')
      + '</div>';
    p.innerHTML = window.BoardHelp.head('{{board.handouts.title}}', 'data-ho="close"', { help: dm })
      + (dm ? '<p class="small muted bhow">{{board.handouts.how}}</p>' : '') + list + add + '<p class="small dmmsg' + (st.msg && !st.busy ? ' bad' : '') + '" role="status">' + esc(st.msg) + '</p>';
    const n = fid && document.getElementById(fid); if (n && n !== f) { n.focus({ preventScroll: true }); if (sel && sel[0] !== null) try { n.setSelectionRange(sel[0], sel[1]); } catch (_) {} }
  }
  function libHtml() {
    if (!st.lib) return '<p class="small muted">{{board.handouts.libraryLoading}}</p>';
    if (!st.lib.length) return '<p class="small muted">{{board.handouts.libraryEmpty}}</p>';
    return '<ul class="bholib">' + st.lib.slice(0, 120).map(a => '<li><button type="button" class="bholibb" data-ho="art" data-pack="' + esc(a.pack) + '" data-monster="' + esc(a.monster) + '">'
      + '<img alt="" loading="lazy" data-art="' + esc(a.pack + '/' + a.monster) + '"><span class="small">' + esc(niceName(a.monster)) + '</span></button></li>').join('') + '</ul>';
  }
  const niceName = id => { const s = String(id || '').replace(/-/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
  function togglePanel(on) {
    st.open = on === undefined ? !st.open : !!on; st.ask = ''; st.msg = '';
    const p = $('#bhopanel'); if (!p) return;
    p.hidden = !st.open; paintBtn();
    if (st.open) { paintPanel(); if (o.isDm()) info(); const f = p.querySelector('[data-ho="open"], #bhotitle'); if (f && !SMALL) f.focus({ preventScroll: true }); }
    else { st.libOpen = false; const b = $('#bhobtn'); if (b) b.focus({ preventScroll: true }); }
  }

  // ── The viewer ─────────────────────────────────────────────────────────────────────
  let back = null;
  async function picUrl(h) {
    if (h.kind === 'art') {
      if (st.blobs.has(h.art)) return st.blobs.get(h.art);
      const r = await fetch('/api/art/' + h.art.split('/').map(encodeURIComponent).join('/'), { headers: { Authorization: o.pb.authStore.token } });
      if (!r.ok) throw new Error('art ' + r.status);
      // a data: address, not a blob: one: the site's CSP allows only 'self', data: and https: pictures (as web/admin.js)
      const blob = await r.blob(), u = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
      st.blobs.set(h.art, u); return u;
    }
    const token = (o.fileToken && o.fileToken()) || await o.pb.files.getToken();   // the board's own while fresh (#525)
    return o.pb.files.getURL(h, SMALL ? h.small : h.file, { token });
  }
  async function openView(id) {
    const h = st.items.find(x => x.id === id); if (!h) return;
    const v = $('#bhoview'); if (!v) return;
    if (!st.view) back = document.activeElement;
    st.view = id;
    const title = h.title ? '<h2 id="bhovt" class="bhovt">' + esc(h.title) + '</h2>' : '<h2 id="bhovt" class="bhovt sr">{{board.handouts.viewer}}</h2>';
    v.innerHTML = '<div class="bhobox">' + title
      + (h.kind === 'note' ? '<p class="bhotext">' + esc(h.note) + '</p>' : '<div class="bhopic"><img alt="' + esc(h.title || '{{plain:board.handouts.picture}}') + '" id="bhoimg"></div>'
        + (h.note ? '<p class="bholine">' + esc(h.note) + '</p>' : ''))   // a picture's line (#695: an NPC's public line)
      + '<div class="bhovbtns">' + (h.kind === 'image' && !o.isDm() && !o.tablet && window.openFeedback ? '<button type="button" class="btn" data-ho="report" data-id="' + esc(h.id) + '"><span aria-hidden="true">🚩</span> {{board.handouts.report}}</button>' : '')
      + '<button type="button" class="btn primary" data-ho="shut">{{board.handouts.close}}</button></div></div>';
    v.hidden = false; v.setAttribute('aria-labelledby', 'bhovt');
    v.querySelector('[data-ho="shut"]').focus({ preventScroll: true });
    if (h.kind !== 'note') {
      try { const u = await picUrl(h), img = $('#bhoimg'); if (img && st.view === id) img.src = u; }
      catch (_) { const img = $('#bhoimg'); if (img && st.view === id) img.replaceWith(Object.assign(document.createElement('p'), { className: 'small muted', textContent: '{{plain:board.handouts.picFailed}}' })); }
    }
  }
  function closeView() {
    const v = $('#bhoview'); if (v) { v.hidden = true; v.innerHTML = ''; }
    st.view = '';
    if (back && back.isConnected && back.focus) try { back.focus({ preventScroll: true }); } catch (_) {}
    back = null;
  }

  // ── The DM's controls ──────────────────────────────────────────────────────────────
  // a new note or library picture: a press without an answer makes one (#1207)
  const api = body => { const b = Object.assign({ table: o.tid }, body); return body.op === 'note' || body.op === 'art' ? window.onceSend(o.pb, '/api/board/handout', b) : o.pb.send('/api/board/handout', { method: 'POST', body: b, requestKey: null }); };
  // the server's reason in our words: too big (413, or a cut-off upload: no status) and too many (429, PocketBase's own
  // English "Too Many Requests.") get our texts (#457, break-it B finding 4); else its message, else "didn't go through"
  const errText = e => e && e.unsure ? '{{plain:common.once.unsure}}' : e && e.status === 429 ? '{{plain:board.msg.tooManyUploads}}' : e && e.status === 413 ? '{{plain:board.maps.tooBig}}'
    : (e && e.response && typeof e.response.message === 'string' && e.response.message && e.status && e.status < 500 ? e.response.message : '{{plain:board.msg.notSent}}');
  async function info() { try { const r = await api({ op: 'info' }); st.info = r; if (st.open) paintPanel(); } catch (_) {} }
  async function act(body, done) {
    if (st.busy) return;
    st.busy = true; st.msg = ''; if (st.open) paintPanel();
    try {
      const r = await api(body);
      st.info = { used: r.used, quota: r.quota, n: r.n, max: r.max };
      if (done) done(r);
    } catch (e) { st.msg = errText(e); }
    st.busy = false; if (st.open) paintPanel();
    load();
  }
  function showNote() {
    const t = ($('#bhotitle') || {}).value || '', n = ($('#bhonote') || {}).value || '';
    if (!n.trim()) { st.msg = '{{plain:board.handouts.writeFirst}}'; paintPanel(); const x = $('#bhonote'); if (x) x.focus(); return; }
    act({ op: 'note', title: t, note: n }, () => { st.title = st.note = ''; o.toast('{{plain:board.handouts.shown}}'); });
  }
  async function upload(f) {
    if (!f || st.busy) return;
    const title = ($('#bhotitle') || {}).value || '';
    st.busy = true; st.msg = '{{plain:board.handouts.uploading}}'; paintPanel();
    try {
      f = await o.shrink(f);   // over 10 MB or 8 MP: shrunk here first (#538 job 4, web/board.js shrinkPic)
      if (!f || f.size > 10 * 1024 * 1024) throw { status: 413 };
      const fd = new FormData(); fd.append('title', title); fd.append('file', f);   // the title first: the server reads it before the picture
      await window.onceSend(o.pb, '/api/board/handout-pic/' + encodeURIComponent(o.tid), fd);
      st.msg = ''; st.title = ''; o.toast('{{plain:board.handouts.shown}}');
    } catch (e) { st.msg = errText(e); }
    st.busy = false; paintPanel(); info(); load();
  }
  async function library() {
    st.libOpen = !st.libOpen; paintPanel();
    if (!st.libOpen) return;
    if (!st.lib) { try { st.lib = (await o.pb.send('/api/art-library', { requestKey: null })).items || []; } catch (_) { st.lib = []; } if (st.open) paintPanel(); }
    // the pictures, a few at a time, as blobs (they need the sign-in header)
    for (const img of document.querySelectorAll('#bhopanel img[data-art]')) {
      const k = img.dataset.art;
      try { img.src = st.blobs.get(k) || await picUrl({ kind: 'art', art: k }); } catch (_) {}
    }
  }

  function onClick(e) {
    const b = e.target.closest('[data-ho]');
    if (!b) { if (e.target.id === 'bhoview') closeView(); return; }
    const id = b.dataset.id, what = b.dataset.ho;
    if (what === 'toggle') togglePanel();
    else if (what === 'close') togglePanel(false);
    else if (what === 'open') openView(id);
    else if (what === 'shut') closeView();
    else if (what === 'report') { const h = st.items.find(x => x.id === id); closeView(); if (h) window.openFeedback('report', { ref: 'handout:' + h.id, label: h.title || '{{plain:board.handouts.picture}}' }); }
    else if (what === 'show') act({ op: 'show', id }, () => o.toast('{{plain:board.handouts.shown}}'));
    else if (what === 'ask') { st.ask = id; paintPanel(); const s = $('#bhopanel [data-ho="remove"]'); if (s) s.focus(); }
    else if (what === 'remove') { st.ask = ''; act({ op: 'remove', id }, () => o.toast('{{plain:board.handouts.removed}}')); }
    else if (what === 'note') showNote();
    else if (what === 'pick') $('#bhofile').click();
    else if (what === 'lib') library();
    else if (what === 'art') act({ op: 'art', pack: b.dataset.pack, monster: b.dataset.monster, title: st.title }, () => { st.title = ''; o.toast('{{plain:board.handouts.shown}}'); });
  }
  function onKey(e) {
    if (e.key !== 'Escape') return;
    if (st.view) { e.stopPropagation(); e.preventDefault(); closeView(); }
    else if (st.open && $('#bhopanel').contains(document.activeElement)) { e.stopPropagation(); togglePanel(false); }
  }

  function mount(opts) {
    if (o) return;
    o = opts;
    const bar = $('#bbar'); if (!bar) return;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'bb'; btn.id = 'bhobtn'; btn.dataset.ho = 'toggle'; btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = '<span aria-hidden="true">📜</span><span class="blab">{{board.handouts.button}}</span><span class="bhocount" aria-hidden="true"></span>';
    bar.insertBefore(btn, bar.querySelector('.bdm'));
    const panel = document.createElement('section'); panel.id = 'bhopanel'; panel.className = 'bpanel bhopanel'; panel.hidden = true;
    panel.setAttribute('aria-label', '{{attr:board.handouts.title}}');
    const view = document.createElement('div'); view.id = 'bhoview'; view.className = 'bhoview'; view.hidden = true;
    view.setAttribute('role', 'dialog'); view.setAttribute('aria-modal', 'true');
    const file = document.createElement('input'); file.type = 'file'; file.id = 'bhofile'; file.accept = 'image/jpeg,image/png,image/webp'; file.hidden = true;
    file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; upload(f); });
    ($('#board') || document.body).appendChild(panel); document.body.append(view, file);   // the panel in #board, under the rail's flyouts (#538)
    document.addEventListener('click', onClick);
    document.addEventListener('input', e => { if (e.target.id === 'bhotitle') st.title = e.target.value; else if (e.target.id === 'bhonote') st.note = e.target.value; });
    document.addEventListener('keydown', onKey, true);
    load();
    // read again on every connect but the first (the load above is the start): the raw PB_CONNECT also fired on the first
    // connect when the board mounted before it, so a slow open read the list twice (#828, as #777 on the sheet); refused
    // at the live cap, the subscription goes live later (#663)
    const sub = window.liveSub(o.pb, () => o.pb.realtime.subscribe('dt/handouts/' + o.tid, soon));
    window.onReconnect(o.pb, soon, sub.ready);
  }
  window.BoardHandouts = Object.freeze({ mount, whenFree, open: id => { if (o) openView(id); } });   // open: a handout card on the map (#697, web/board-cards.js)
})();
