// Web app: cards on the map-mode board (#697, for #679 and #689; spec: project doc claude/canvas-cards-spec.md; server:
// server/pb_hooks/board_cards.pb.js + board_cards.js; data: board_cards). Notes, NPC portraits and handouts the DM puts
// on the map, hidden until the DM shows them.
// What it does: draws the board's cards in #bcards (web/board.js puts that layer over the fog and under the tokens, so
// players see a shown card even in fog: Menno's call, the Show item says so). A tap or click opens a card full screen
// in the handout viewer's look (web/board-handouts.css); a handout card opens the handout itself. The DM and the seated
// co-DM get the card's menu (BOARD.menu.add: Show or Hide, Size, Remove) and, in Edit map, "Add a note / an NPC / a
// handout here" on the map; there they also drag a card, and the move is sent once, on the drop. Remove keeps its way
// back for ↶ (BOARD.menu.removed): the card comes back hidden, then shown again if it was.
// Why its own file: the board (web/board.js) only mounts it, as the handouts: BoardCards.mount({tid, pb, board, isDm,
// ownDm, fileToken, editing}). Live: the server pings dt/cards/<board> (no content) and this page reads the list again
// through the read rule (players get the shown cards only), 300 ms after the last ping, at most 40 rows.
// An NPC card holds only what players may see (name, shown line, art key: the server copies them); its picture comes
// from GET /api/board/card/<table>/<card>, else its art key's painted token, else its initial. Every text is set as
// text, never as HTML (REVIEW R4). Texts: src/text/board.json "cards".
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const MAX = 40, TEXT = 2000;   // as the server (board_cards.js)
  const SIZES = [['small', 3], ['medium', 5], ['large', 8]];   // a card's width in squares
  let o = null;   // the mount's options
  const st = { items: [], view: '', nopic: new Set() };   // nopic: NPC cards whose picture route said no (no upload)
  const B = () => window.BOARD;
  const live = () => !!(B() && B().state().live);
  const nameOf = c => c.title || (c.kind === 'note' ? '{{plain:board.cards.note}}' : '{{plain:board.cards.card}}');
  const FI = window.FOE_ICONS ? window.FOE_ICONS(() => paint()) : null;

  // ── Reading the list ───────────────────────────────────────────────────────────────
  let loading = false, again = false, timer = null;
  async function load() {
    const bid = o.board(); if (!bid) return;
    if (loading) { again = true; return; }
    loading = true;
    try {
      st.items = (await o.pb.collection('board_cards').getList(1, MAX, { filter: o.pb.filter('board = {:b}', { b: bid }), sort: 'created', requestKey: null })).items;
      st.nopic.clear();   // a portrait uploaded since the last read shows at the next ping, no reload (#697 review)
      if (st.view && !st.items.some(c => c.id === st.view)) closeView();   // hidden or removed while open
      paint();
    } catch (_) { /* offline or refused: the cards stay as they were; the next ping or reconnect reads again */ }
    loading = false;
    if (again) { again = false; load(); }
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(load, 300); };

  // ── Drawing ───────────────────────────────────────────────────────────────────────
  function inner(c) {
    const hid = c.shown ? '' : '<span class="bchid">{{board.cards.hidden}}</span>';
    if (c.kind === 'npc') return hid + '<span class="bcpic" data-pic="' + esc(c.id) + '"></span><span class="bct">' + esc(c.title) + '</span>' + (c.text ? '<span class="bcx">' + esc(c.text) + '</span>' : '');
    if (c.kind === 'handout') return hid + '<span class="bct"><span class="emo" aria-hidden="true">📜</span> ' + esc(c.title || '{{plain:board.cards.handout}}') + '</span>';
    return hid + '<span class="bcx">' + esc(c.text) + '</span>';
  }
  function paint() {
    const box = $('#bcards'); if (!box || !o) return;
    const f = document.activeElement, fid = f && box.contains(f) ? f.dataset.id : '';
    box.innerHTML = st.items.map(c => '<button type="button" class="bcard ' + esc(c.kind) + (c.shown ? '' : ' hid') + '" data-id="' + esc(c.id) + '" aria-haspopup="dialog" style="transform:translate(' + (+c.x || 0) + 'px,' + (+c.y || 0) + 'px);width:' + (+c.w || 240) + 'px;--fs:' + Math.max(12, Math.round((+c.w || 240) / 16)) + 'px">' + inner(c) + '</button>').join('');
    for (const el of box.querySelectorAll('[data-pic]')) face(el, st.items.find(c => c.id === el.dataset.pic));
    const n = fid && box.querySelector('.bcard[data-id="' + fid + '"]'); if (n) n.focus({ preventScroll: true });
  }
  // an NPC card's face: its picture (the card route), else its art key's painted token, else its initial
  const artOf = c => { const a = FI && /^tok:(npcs|enemies)\/([a-z0-9-]+)$/.exec(c.art || ''); return a ? (a[1] === 'npcs' ? FI.npcArt(a[2]) : FI.monsterArt(a[2])) : ''; };
  async function face(el, c) {
    if (!el || !c) return;
    el.textContent = Array.from(c.title || '?')[0];
    let token = ''; if (!st.nopic.has(c.id)) try { token = (o.fileToken && o.fileToken()) || await o.pb.files.getToken(); } catch (_) { /* no token: the art */ }
    const route = token ? '/api/board/card/' + encodeURIComponent(o.tid) + '/' + encodeURIComponent(c.id) + '?token=' + encodeURIComponent(token) : '';
    const urls = [route, artOf(c)].filter(Boolean);
    const next = () => { const u = urls.shift(); if (!u || !el.isConnected) return;
      const img = new Image(); img.alt = '';
      img.onload = () => { if (el.isConnected) { el.textContent = ''; el.appendChild(img); } };
      img.onerror = () => { if (u === route) st.nopic.add(c.id); next(); };   // no upload (404): its art, else the initial
      img.src = u; };
    next();
  }

  // ── The viewer (the handout viewer's look) ─────────────────────────────────────────────
  let back = '';
  function shell(html) {
    const v = $('#bcview'); v.innerHTML = '<div class="bhobox bcbox">' + html + '</div>'; v.hidden = false; v.setAttribute('aria-labelledby', 'bcvt'); return v;
  }
  async function openView(id) {
    const c = st.items.find(x => x.id === id); if (!c) return;
    if (c.kind === 'handout') { if (window.BoardHandouts && window.BoardHandouts.open) window.BoardHandouts.open(c.ref); return; }
    back = id; st.view = id;
    const v = shell('<h2 id="bcvt" class="bhovt' + (c.title ? '' : ' sr') + '">' + esc(nameOf(c)) + '</h2>'
      + (c.kind === 'npc' ? '<div class="bhopic"><span class="bcpic big" id="bcvpic"></span></div>' + (c.text ? '<p class="bholine">' + esc(c.text) + '</p>' : '') : '<p class="bhotext">' + esc(c.text) + '</p>')
      + '<div class="bhovbtns"><button type="button" class="btn primary" data-bc="shut">{{board.cards.close}}</button></div>');
    v.querySelector('[data-bc="shut"]').focus({ preventScroll: true });
    if (c.kind === 'npc') face($('#bcvpic'), c);
  }
  function closeView() {
    const v = $('#bcview'); if (!v || v.hidden) return;
    v.hidden = true; v.innerHTML = ''; st.view = '';
    const el = back && $('#bcards .bcard[data-id="' + back + '"]'); back = '';
    (el || $('#bstage')).focus({ preventScroll: true });   // back to the map
  }
  // the DM's new note: typed here, placed hidden at the spot the menu opened on
  let noteAt = null;
  function noteForm(w) {
    noteAt = w; back = '';
    const v = shell('<h2 id="bcvt" class="bhovt">{{board.cards.newNote}}</h2>'
      + '<label class="bholab"><span class="small muted">{{board.cards.noteLabel}}</span><textarea id="bcnote" maxlength="' + TEXT + '" rows="5"></textarea></label>'
      + '<p class="small dmmsg" id="bcmsg" role="status"></p>'
      + '<div class="bhovbtns bcbtns"><button type="button" class="btn" data-bc="shut">{{board.cards.cancel}}</button><button type="button" class="btn primary" data-bc="place">{{board.cards.place}}</button></div>');
    v.querySelector('#bcnote').focus();
  }

  // ── The DM's controls ──────────────────────────────────────────────────────────────
  const api = body => o.pb.send('/api/board/cards', { method: 'POST', body: Object.assign({ table: o.tid }, body), requestKey: null });
  const fail = e => B().toast(B().errText(e), 'bad');
  async function act(body) { try { const r = await api(body); load(); return r; } catch (e) { fail(e); return null; } }
  const width = n => Math.round(Math.min(2000, Math.max(60, n * (B().geom.sq || 70))));
  const addBody = (w, body) => Object.assign({ op: 'add', x: Math.round(w.x - width(5) / 2), y: Math.round(w.y), w: width(5) }, body);
  const add = (w, body) => act(addBody(w, body)).then(r => { if (r) B().toast('{{plain:board.cards.placed}}'); });
  // the note stays in its box until the server takes it (a refusal, e.g. angle brackets, says why there)
  let placing = false;
  async function placeNote() {
    const t = ($('#bcnote') || {}).value || '', say = m => { const p = $('#bcmsg'); p.textContent = m; p.classList.add('bad'); $('#bcnote').focus(); };
    if (!t.trim()) { say('{{plain:board.cards.writeFirst}}'); return; }
    if (placing) return;
    placing = true;
    try { await api(addBody(noteAt, { kind: 'note', text: t })); closeView(); B().toast('{{plain:board.cards.placed}}'); load(); }
    catch (e) { say(B().errText(e)); }
    placing = false;
  }
  const sheet = () => matchMedia('(pointer: coarse)').matches;
  function pickFrom(hit, title, list, kind) {
    window.BoardMenu.open({ x: hit.sx, y: hit.sy, sheet: sheet(), title, items: list.map(x => ({ t: x.n, run: () => add(hit.w, { kind, ref: x.id }) })) });
  }
  async function npcs(hit) {
    let list = [];
    // shortcut: the first 50 NPCs by name; a search in the menu when a DM has more
    try { list = (await o.pb.collection('npcs').getList(1, 50, { filter: o.pb.filter('owner = {:me}', { me: o.pb.authStore.record.id }), sort: 'name', fields: 'id,name', requestKey: null })).items; } catch (e) { fail(e); return; }
    if (!list.length) { B().toast('{{plain:board.cards.noNpcs}}'); return; }
    pickFrom(hit, '{{plain:board.cards.addNpc}}', list.map(n => ({ id: n.id, n: n.name })), 'npc');
  }
  async function handouts(hit) {
    let list = [];
    try { list = await o.pb.collection('board_handouts').getFullList({ filter: o.pb.filter('table = {:t}', { t: o.tid }), sort: '-shown', requestKey: null }); } catch (e) { fail(e); return; }
    if (!list.length) { B().toast('{{plain:board.cards.noHandouts}}'); return; }
    pickFrom(hit, '{{plain:board.cards.addHandout}}', list.map(h => ({ id: h.id, n: h.title || String(h.note || '').split('\n')[0].slice(0, 60) || '{{plain:board.handouts.picture}}' })), 'handout');
  }
  function remove(c) {
    const what = nameOf(c), copy = { kind: c.kind, ref: c.ref || undefined, text: c.kind === 'note' ? c.text : undefined, x: c.x, y: c.y, w: c.w }, shown = c.shown;
    act({ op: 'remove', id: c.id }).then(r => { if (!r) return;
      // ↶: the card again (a new one, hidden), then shown if it was. An NPC that's no longer this table DM's can't come back.
      B().menu.removed(what, async () => {
        try { const a = await api(Object.assign({ op: 'add' }, copy)); if (shown && a.card) await api({ op: 'show', id: a.card.id }); B().toast('{{plain:board.menu.putBack what=' + what + '}}'); }
        catch (e) { B().toast(e && e.status === 404 && c.kind === 'npc' ? '{{plain:board.cards.npcGone}}' : B().errText(e), 'bad'); }
        load();
      });
    });
  }
  function menu(hit) {
    if (!o.isDm() || !live()) return null;
    const el = hit.el && hit.el.closest && hit.el.closest('.bcard'), c = el && st.items.find(x => x.id === el.dataset.id);
    if (c) return { title: nameOf(c), items: [
      c.shown ? { t: '{{plain:board.cards.hide}}', run: () => act({ op: 'hide', id: c.id }) }
        : { t: '{{plain:board.cards.show}}', h: '{{plain:board.cards.showHelp}}', run: () => act({ op: 'show', id: c.id }) },
      { t: '{{plain:board.cards.size}}', run: () => window.BoardMenu.open({ x: hit.sx, y: hit.sy, sheet: sheet(), title: '{{plain:board.cards.size}}',
        items: SIZES.map(([k, n]) => ({ t: k === 'small' ? '{{plain:board.cards.small}}' : k === 'medium' ? '{{plain:board.cards.medium}}' : '{{plain:board.cards.large}}', run: () => act({ op: 'size', id: c.id, w: width(n) }) })) }) },
      { t: '{{plain:board.cards.remove}}', run: () => remove(c) }] };
    if (!o.editing()) return null;
    // the empty map in Edit map: added after the map's own items (web/board.js menuFor, `also`)
    if (st.items.length >= MAX) return { also: [] };
    return { also: [{ t: '{{plain:board.cards.addNote}}', run: () => noteForm(hit.w) }]
      .concat(o.ownDm() ? [{ t: '{{plain:board.cards.addNpc}}', run: () => npcs(hit) }] : [])   // the co-DM's NPCs aren't the table's (D3)
      .concat([{ t: '{{plain:board.cards.addHandout}}', run: () => handouts(hit) }]) };
  }

  // ── Pointer and keys ───────────────────────────────────────────────────────────────
  // A tap opens the card (the board pans on the same press, so the tap is told by a short, still press). In Edit map
  // the DM's press drags the card instead (the board doesn't see it); held still on a phone, it opens the menu.
  let tap = null, drag = null;
  function onDown(e) {
    const el = e.target.closest('.bcard'); if (!el || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const c = st.items.find(x => x.id === el.dataset.id); if (!c) return;
    if (o.isDm() && o.editing() && live()) {
      e.stopPropagation(); el.setPointerCapture(e.pointerId);
      const d = drag = { el, c, pid: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
      if (e.pointerType === 'touch') d.hold = setTimeout(() => { if (drag !== d || d.moved) return; drag = null; B().menu.at(d.sx, d.sy, el, true); }, 500);
      return;
    }
    tap = { id: c.id, pid: e.pointerId, sx: e.clientX, sy: e.clientY, t: performance.now() };
  }
  function onMove(e) {
    const d = drag; if (!d || d.pid !== e.pointerId) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy; if (!d.moved && Math.hypot(dx, dy) < 6) return;
    if (!d.moved) { d.moved = true; clearTimeout(d.hold); d.el.classList.add('lift'); }
    const w = B().geom.delta(dx, dy); d.to = { x: Math.round(d.c.x + w.x), y: Math.round(d.c.y + w.y) };
    d.el.style.transform = 'translate(' + d.to.x + 'px,' + d.to.y + 'px)';
  }
  function onUp(e) {
    const d = drag;
    if (d && d.pid === e.pointerId) {
      drag = null; clearTimeout(d.hold); d.el.classList.remove('lift');
      if (!d.moved) { if (e.type === 'pointerup') tapped(d.c.id); return; }
      if (e.type !== 'pointerup' || !d.to) { paint(); return; }
      Object.assign(d.c, d.to); act({ op: 'move', id: d.c.id, x: d.to.x, y: d.to.y });
      return;
    }
    const t = tap; tap = null;
    if (t && t.pid === e.pointerId && e.type === 'pointerup' && Math.hypot(e.clientX - t.sx, e.clientY - t.sy) < 6 && performance.now() - t.t < 450) tapped(t.id);
  }
  // a tap's card opens on the click that follows it (else that click lands on the new viewer's backdrop and shuts it),
  // or after 400 ms when no click comes
  let pend = '', pendT = 0;
  function tapped(id) { pend = id; clearTimeout(pendT); pendT = setTimeout(() => { if (pend === id) { pend = ''; openView(id); } }, 400); }
  function onClick(e) {
    if (pend) { const id = pend; pend = ''; clearTimeout(pendT); openView(id); return; }
    const b = e.target.closest('[data-bc]');
    if (b) { if (b.dataset.bc === 'shut') closeView(); else if (b.dataset.bc === 'place') placeNote(); return; }
    if (e.target.id === 'bcview') { closeView(); return; }
    const el = e.target.closest('#bcards .bcard'); if (el && e.detail === 0) openView(el.dataset.id);   // Enter or Space on a card (a pointer's tap: onUp)
  }
  function onKey(e) {
    const v = $('#bcview');
    if (v && !v.hidden) {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeView(); }
      else if (e.key === 'Tab') { const f = [...v.querySelectorAll('button,textarea')]; const i = f.indexOf(document.activeElement);   // focus stays in the viewer
        e.preventDefault(); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus(); }
      return;
    }
    const el = e.target.closest && e.target.closest('#bcards .bcard');
    if (el && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {   // the menu by keyboard, at the card
      e.preventDefault(); const r = el.getBoundingClientRect(); B().menu.at(r.left + Math.min(r.width / 2, 40), r.top + Math.min(r.height / 2, 40), el, false);
    }
  }

  function mount(opts) {
    if (o) return;
    o = opts;
    const view = document.createElement('div'); view.id = 'bcview'; view.className = 'bhoview'; view.hidden = true;
    view.setAttribute('role', 'dialog'); view.setAttribute('aria-modal', 'true');
    document.body.appendChild(view);
    const box = $('#bcards'); if (box) box.addEventListener('pointerdown', onDown);
    addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onUp);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
    if (B() && B().menu) B().menu.add(menu);
    const bid = o.board();
    if (bid) o.pb.realtime.subscribe('dt/cards/' + bid, soon).catch(() => {});
    o.pb.realtime.subscribe('PB_CONNECT', soon).catch(() => {});
    load();
  }
  window.BoardCards = Object.freeze({ mount });
})();
