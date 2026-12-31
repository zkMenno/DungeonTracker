// Web app: saved scenes and stickers on the map-mode board (#344, map mode gap 4; the project doc
// claude/map-mode-parity.md, "The four gaps"; server: server/pb_hooks/scenes.pb.js and scenes_utils.js,
// server/board_stickers.go; data: board_scenes, board_stickers, boards.stickers).
// Decided (Menno, 24 Nov 21:10): a scene belongs to the DM's account, loads at any of their tables, and counts toward
// their 100 MB (with handouts and sticker pictures).
// What it does:
//   • Stickers, on every board (the tablet too): small props laid on the map, drawn under the fog and the tokens in
//     their own layer (#bstickers, inside the board's world, so they pan and zoom with it at no cost per frame). A drawn set
//     (emoji, the same names as scenes_utils.js BUILT_IN) and the DM's own pictures (GET /api/board/sticker/…, with
//     the board's file token) and the art (#562: props and effects, /art/tokens/<key>.webp, drawn from the key alone,
//     so players and the tablet never load the list). Redrawn only when the list or the grid changes.
//   • The DM's 🧩 Stickers button: a panel with the DM's own pictures (and Upload), then the library: a search box,
//     category chips, the drawn set and the art (server/pb_hooks/board_art.js as /board-art.js, loaded when the panel
//     first opens; its pictures load as they scroll into view; laid at the size the art library gives); a tap lays one in the
//     middle of the view. While the panel is open, the DM drags a sticker to move it, and taps one to pick it (it stays picked: #538): Smaller,
//     Bigger, Turn and Remove then act on it, and Delete removes it. A right-click or a long press on a sticker opens the
//     board's menu with the same actions (#538 job 2), panel open or not; Undo puts a removed one back. Each change goes to POST /api/board/sticker and every board takes it in.
//   • The DM's 🎬 Scenes button: a panel with their scenes (newest first): Load (after an "are you sure", then an Undo
//     while it's there), Scene Prep notes (only ever in this DM's own list answer), Save over, Delete; and "Save this
//     board as a scene" with a name and notes.
// It is its own file so the board (web/board.js) only mounts it: BoardScenes.mount({tid, pb, toast, isDm, tablet,
// stickers, take, readMaps, readFight, fileToken}), after the board has read its table. Texts: src/text/board.json
// "scenes" and "stickers".
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const MB = n => !n ? '0 KB' : n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace(/\.0$/, '') + ' MB';
  // the drawn set: the server's list (scenes_utils.js BUILT_IN), each an emoji and its name
  const SET = { door: '🚪', chest: '🧰', trap: '🪤', light: '🕯️', campfire: '🔥', barrel: '🛢️', crate: '📦', table: '🪑', ladder: '🪜', statue: '🗿',
    tree: '🌲', rock: '🪨', bones: '💀', coffin: '⚰️', treasure: '💰', potion: '🧪', web: '🕸️', altar: '⛩️', fountain: '⛲', lever: '🎚️' };
  const NAMES = { door: '{{plain:board.stickers.door}}', chest: '{{plain:board.stickers.chest}}', trap: '{{plain:board.stickers.trap}}', light: '{{plain:board.stickers.light}}',
    campfire: '{{plain:board.stickers.campfire}}', barrel: '{{plain:board.stickers.barrel}}', crate: '{{plain:board.stickers.crate}}', table: '{{plain:board.stickers.table}}',
    ladder: '{{plain:board.stickers.ladder}}', statue: '{{plain:board.stickers.statue}}', tree: '{{plain:board.stickers.tree}}', rock: '{{plain:board.stickers.rock}}',
    bones: '{{plain:board.stickers.bones}}', coffin: '{{plain:board.stickers.coffin}}', treasure: '{{plain:board.stickers.treasure}}', potion: '{{plain:board.stickers.potion}}',
    web: '{{plain:board.stickers.web}}', altar: '{{plain:board.stickers.altar}}', fountain: '{{plain:board.stickers.fountain}}', lever: '{{plain:board.stickers.lever}}' };
  // the art's categories (board_art.js CATS), in its order
  const CATS = { effects: '{{plain:board.stickers.cEffects}}', 'tavern-and-home': '{{plain:board.stickers.cTavern}}', dungeon: '{{plain:board.stickers.cDungeon}}',
    nature: '{{plain:board.stickers.cNature}}', 'town-and-market': '{{plain:board.stickers.cTown}}', 'arcane-and-library': '{{plain:board.stickers.cArcane}}',
    temple: '{{plain:board.stickers.cTemple}}', 'water-and-coast': '{{plain:board.stickers.cWater}}', 'castle-and-siege': '{{plain:board.stickers.cCastle}}',
    'ship-and-vehicles': '{{plain:board.stickers.cShip}}', 'traps-and-hazards': '{{plain:board.stickers.cTraps}}', 'doors-walls-stairs': '{{plain:board.stickers.cDoors}}',
    'underdark-and-cave': '{{plain:board.stickers.cUnderdark}}', 'planar-and-eldritch': '{{plain:board.stickers.cPlanar}}', 'camp-and-travel': '{{plain:board.stickers.cCamp}}',
    'farm-and-animals': '{{plain:board.stickers.cFarm}}', 'light-and-remains': '{{plain:board.stickers.cLight}}', 'treasure-and-loot': '{{plain:board.stickers.cTreasure}}',
    markers: '{{plain:board.stickers.cMarkers}}' };
  const artSrc = key => '/art/tokens/' + key + '.webp';
  // an art sticker's name: the list's, else (players' boards never load it) its file name made readable
  const artName = key => { const a = window.BOARD_ART && window.BOARD_ART.LIST.find(x => x[0] === key);
    return a ? a[1] : key.replace(/^[a-z]+\/(?:fx-)?/, '').replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()); };
  let o = null, artWait = null;
  const st = { painted: '', sel: '', drag: null, sk: { open: false, own: null, busy: false, msg: '', info: null, ask: '', q: '', cat: 'all', artBad: false },
    sc: { open: false, items: null, undo: false, busy: false, msg: '', ask: '', edit: '', name: '', notes: '', ename: '', enotes: '', info: null, loaded: '' }, token: '', tokenAt: 0 };
  // the server's reason in our words: too big (413, or a cut-off upload: no status) and too many (429, PocketBase's own
  // English "Too Many Requests.") get our texts (#457, break-it B finding 4); else its message, else "didn't go through"
  const errText = e => e && e.unsure ? '{{plain:common.once.unsure}}' : e && e.status === 429 ? '{{plain:board.msg.tooManyUploads}}' : e && e.status === 413 ? '{{plain:board.maps.tooBig}}'
    : (e && e.response && typeof e.response.message === 'string' && e.response.message && e.status && e.status < 500 ? e.response.message : '{{plain:board.msg.notSent}}');
  const send = (path, body, signal) => o.pb.send(path, { method: 'POST', body: Object.assign({ table: o.tid }, body), requestKey: null, signal });

  // ── The sticker layer (everyone) ─────────────────────────────────────────────────────────────────────
  // the file token for the DM's own pictures: the board's own while it's fresh, else ours. PocketBase's last about
  // 3 minutes, so ours is asked for again after 90 s (#394: a picture added later used a token that had run out)
  async function token() {
    const t = o.fileToken && o.fileToken(); if (t) return t;
    if (st.token && Date.now() - st.tokenAt < 90000) return st.token;
    try { st.token = await o.pb.files.getToken(); st.tokenAt = Date.now(); } catch (_) {}
    return st.token;
  }
  const picUrl = (id, tok) => '/api/board/sticker/' + encodeURIComponent(o.tid) + '/' + encodeURIComponent(id) + '?token=' + encodeURIComponent(tok || '');
  function layer() {
    let l = $('#bstickers');
    if (!l) { const w = $('#bworld'), t = $('#bfog') || $('#btokens'); if (!w || !t) return null;   // under the fog layer (one under fog reaches only the DM's board, #352)
      l = document.createElement('div'); l.id = 'bstickers'; l.className = 'bstickers'; l.setAttribute('aria-hidden', 'true'); w.insertBefore(l, t); }
    return l;
  }
  async function paint(force) {
    const l = layer(); if (!l || !window.BOARD) return;
    const list = o.stickers() || [], g = window.BOARD.geom, sq = g.sq, z = g.sqToWorld(0, 0);
    const key = JSON.stringify([list, sq, z.x, z.y, st.sel, st.sk.open]);
    if (!force && key === st.painted) return;
    st.painted = key;
    l.classList.toggle('edit', o.isDm() && st.sk.open);
    const own = list.some(s => s.s.slice(0, 2) === 'u:'), tok = own ? await token() : '';
    for (const el of [...l.children]) if (!list.some(s => s.id === el.dataset.id)) el.remove();
    for (const s of list) {
      let el = l.querySelector('[data-id="' + s.id + '"]');
      if (!el || el.dataset.s !== s.s) {
        if (el) el.remove();
        el = document.createElement('div'); el.className = 'bstk'; el.dataset.id = s.id; el.dataset.s = s.s;
        if (s.s.slice(0, 2) === 'b:') el.innerHTML = '<span class="bstke">' + esc(SET[s.s.slice(2)] || '?') + '</span>';
        else { const im = document.createElement('img'); im.alt = ''; im.draggable = false; im.src = s.s.slice(0, 2) === 'a:' ? artSrc(s.s.slice(2)) : picUrl(s.s.slice(2), tok); el.appendChild(im); }
        l.appendChild(el);
      }
      if (st.drag && st.drag.id === s.id && st.drag.moved) continue;   // under the finger
      place(el, s, sq);
      el.classList.toggle('sel', st.sel === s.id && st.sk.open);
    }
  }
  function place(el, s, sq) {
    const p = window.BOARD.geom.sqToWorld(s.x, s.y), w = s.w * sq;
    el.style.width = el.style.height = w + 'px';
    el.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px) rotate(' + (s.r * 90) + 'deg)';
    el.classList.toggle('fl', s.fl === true);   // mirrored left-right (#411; board-scenes.css flips the picture inside)
    el.style.setProperty('--fs', (w * 0.78) + 'px');
  }

  // dragging a sticker (the DM, with the Stickers panel open): it follows the finger 1:1, lands on release. web/board.js
  // asks here at each press on the map that nothing above it took (a token, Reveal here, a second finger): true: it is
  // ours; a function: the map pans under a drag, and a tap runs it. So a ship over the whole screen (over BIG squares)
  // moves only once it is picked (#1230)
  const BIG = 8, MAX_W = 14;   // (MAX_W: scenes_utils.js has the same)
  function onDown(e) {
    if (!o.isDm() || !st.sk.open || e.button > 0) return null;   // (the right button: the board's menu, #538)
    const el = e.target.closest('.bstk'), s = el && (o.stickers() || []).find(x => x.id === el.dataset.id); if (!s) return null;
    if (s.w > BIG && st.sel !== s.id) return () => pick(s.id);
    e.preventDefault();
    const d = st.drag = { id: s.id, el, sx: e.clientX, sy: e.clientY, x: s.x, y: s.y, moved: false, pid: e.pointerId };
    // a finger held still: its menu (#538 job 2; web/board.js's long press doesn't reach here while the panel is open)
    if (e.pointerType === 'touch' && window.BOARD && window.BOARD.menu) d.hold = setTimeout(() => { if (st.drag === d && !d.moved) { d.held = true; window.BOARD.menu.at(d.sx, d.sy, el, true); } }, 500);
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
    el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
    return true;
  }
  function pick(id) { st.sel = id; paint(true); paintSk(); }
  function dragEnd(d) {
    d.el.removeEventListener('pointermove', onMove); d.el.removeEventListener('pointerup', onUp); d.el.removeEventListener('pointercancel', onUp);
    d.el.classList.remove('drag'); clearTimeout(d.hold); st.drag = null;
  }
  function dragStop() { if (st.drag) { dragEnd(st.drag); paint(true); } }   // a second finger: the map zooms, the sticker goes back
  function onMove(e) {
    const d = st.drag; if (!d || e.pointerId !== d.pid) return;
    const sq = window.BOARD.geom.sq, w = window.BOARD.geom.delta(e.clientX - d.sx, e.clientY - d.sy), dx = w.x / sq, dy = w.y / sq;   // (a turned map in minis mode, #478)
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    d.moved = true; clearTimeout(d.hold); d.el.classList.add('drag');
    const s = (o.stickers() || []).find(x => x.id === d.id); if (!s) return;
    place(d.el, Object.assign({}, s, { x: d.x + dx, y: d.y + dy }), sq);
    d.nx = Math.round((d.x + dx) * 10) / 10; d.ny = Math.round((d.y + dy) * 10) / 10;
  }
  function onUp(e) {
    const d = st.drag; if (!d || e.pointerId !== d.pid) return;
    dragEnd(d);
    const s = (o.stickers() || []).find(x => x.id === d.id); if (!s) return;
    if (d.moved && e.type === 'pointerup') queue(c => put(Object.assign({}, cur(d.id) || s, { x: d.nx, y: d.ny }), c));   // after any queued tap (#936)
    else if (!d.moved) { if (!d.held && e.type === 'pointerup') pick(s.w > BIG && st.sel === s.id ? '' : s.id); }   // a picked sticker stays picked (#538 job 2); a big one is put down, so the map can move again
    else paint(true);
  }

  // ── The DM's Stickers panel ──────────────────────────────────────────────────────────────────────────
  // a new sticker: a press without an answer makes one (#1207, sw-register.js onceSend)
  const newSticker = k => window.onceSend(o.pb, '/api/board/sticker', { table: o.tid, op: 'put', st: k }, STEP_MS);
  async function put(s, signal) {
    const k = { s: s.s, x: s.x, y: s.y, w: s.w, r: s.r, fl: s.fl === true };
    try { const r = await (s.id ? send('/api/board/sticker', { op: 'put', st: Object.assign({ id: s.id }, k) }, signal) : newSticker(k)); o.take(r.board, r.fogged); }
    catch (e) { if (e.unsure || !(signal && signal.aborted)) o.toast(errText(e), 'bad'); paint(true); }
  }
  const on = v => Math.min(500, Math.max(-500, Math.round(v * 10) / 10));   // a place the server takes
  async function addSticker(key, w) {
    if (st.sk.busy) return;
    const g = window.BOARD.geom, z0 = g.sqToWorld(0, 0), c = g.toWorld(innerWidth / 2, innerHeight / 2);
    w = w || 1; const x = on((c.x - z0.x) / g.sq - w / 2), y = on((c.y - z0.y) / g.sq - w / 2);   // its middle in the middle of the view
    st.sk.busy = true; paintSk();
    try {
      const had = new Set((o.stickers() || []).map(s => s.id));
      const r = await newSticker({ s: key, x, y, w, r: 0 });
      o.take(r.board, r.fogged);
      const n = (o.stickers() || []).find(s => !had.has(s.id)); if (n) st.sel = n.id;   // (one laid under fog too: o.stickers has those)
      st.sk.msg = '';
    } catch (e) { st.sk.msg = errText(e); }
    st.sk.busy = false; paintSk(); paint(true);
  }
  function selected() { return (o.stickers() || []).find(s => s.id === st.sel) || null; }
  const nameOf = s => s.s.slice(0, 2) === 'b:' ? NAMES[s.s.slice(2)] || '?' : s.s.slice(0, 2) === 'a:' ? artName(s.s.slice(2)) : '{{plain:board.stickers.ownNoName}}';
  // one change at a time, each made from the sticker as the last answer left it (#633: Bigger then Turn tapped quickly
  // sent Turn from the old sticker, so whichever answer landed last undid the other)
  // A drag joins the same queue. A request with no answer in STEP_MS is cancelled, so it can't hold later taps or land
  // late over them (#936); the board then repaints from the last answer. A copy (a new sticker) is sent twice at most, so it
  // holds them for two of those.
  let acting = Promise.resolve();
  const STEP_MS = 8000, cur = id => (o.stickers() || []).find(x => x.id === id);
  function queue(job) {
    return (acting = acting.then(() => {
      const c = new AbortController(), t = setTimeout(() => c.abort(), STEP_MS);
      return Promise.resolve(job(c.signal)).finally(() => clearTimeout(t));
    }).catch(() => {}));
  }
  function act(what, s) {
    const id = (s || selected() || {}).id; if (!id) return acting;
    return queue(sig => actNow(what, cur(id), sig));
  }
  async function actNow(what, s, sig) {
    if (!s) return;
    if (what === 'remove') {   // Undo puts it back (a new one in its place: the server's history doesn't hold stickers)
      try { const r = await send('/api/board/sticker', { op: 'del', id: s.id }, sig); if (st.sel === s.id) st.sel = ''; o.take(r.board, r.fogged);
        if (window.BOARD && window.BOARD.menu) window.BOARD.menu.removed(nameOf(s), () => put({ s: s.s, x: s.x, y: s.y, w: s.w, r: s.r, fl: s.fl })); }
      catch (e) { if (!(sig && sig.aborted)) o.toast(errText(e), 'bad'); }
      paintSk(); return;
    }
    if (what === 'duplicate') { await put({ s: s.s, x: s.x + 1, y: s.y + 1, w: s.w, r: s.r, fl: s.fl }, sig); return; }
    const n = Object.assign({}, s);
    // half a square at a time; over BIG a whole one, around its middle, so a ship stays under the tokens on it (#1230)
    if (what === 'smaller') n.w = s.w > BIG ? Math.max(BIG, s.w - 1) : Math.max(0.5, Math.round((s.w - 0.5) * 10) / 10);
    if (what === 'bigger') n.w = s.w >= BIG ? Math.min(MAX_W, s.w + 1) : Math.min(BIG, Math.round((s.w + 0.5) * 10) / 10);
    if (Math.max(n.w, s.w) > BIG) { n.x = on(s.x + (s.w - n.w) / 2); n.y = on(s.y + (s.w - n.w) / 2); }
    if (what === 'turn') n.r = (s.r + 1) % 4;
    if (what === 'flip') { if (s.fl === true) delete n.fl; else n.fl = true; }
    await put(n, sig); paintSk();
  }
  async function ownList() {
    try { const r = await send('/api/board/sticker', { op: 'own' }); st.sk.own = r.items || []; st.sk.info = r; } catch (_) { st.sk.own = st.sk.own || []; }
    if (st.sk.open) paintSk();
  }
  async function upload(f) {
    if (!f || st.sk.busy) return;
    st.sk.busy = true; st.sk.msg = '{{plain:board.stickers.uploading}}'; paintSk();
    try {
      const name = String(f.name || '').replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 40);
      f = await o.shrink(f);   // over 10 MB or 8 MP: shrunk here first (#538 job 4, web/board.js shrinkPic)
      if (!f || f.size > 10 * 1024 * 1024) throw { status: 413 };
      const fd = new FormData(); fd.append('name', name); fd.append('file', f);
      const r = await window.onceSend(o.pb, '/api/board/map/sticker', fd);
      st.sk.msg = ''; st.sk.busy = false; await ownList(); if (r && r.id) await addSticker('u:' + r.id);
    } catch (e) { st.sk.msg = errText(e); }
    st.sk.busy = false; paintSk();
  }
  async function forget(id) {
    try { const r = await send('/api/board/sticker', { op: 'forget', id }); st.sk.own = r.items || []; st.sk.info = r; st.sk.ask = ''; }   // the boards take the change in live
    catch (e) { st.sk.msg = errText(e); }
    paintSk();
  }
  // the art list (/board-art.js), the first time the panel opens
  function loadArt() {
    if (window.BOARD_ART || artWait) return;
    artWait = new Promise(ok => { const sc = document.createElement('script'); sc.src = o.asset('/board-art.js'); sc.onload = ok;
      sc.onerror = () => { st.sk.artBad = true; artWait = null; sc.remove(); ok(); }; document.head.appendChild(sc); })
      .then(() => { if (st.sk.open) paintLib(); });
  }
  // the library: chips, then what the search and the chip leave (the drawn set first). Searches the name and the file
  // name ("mimic" finds the suspicious chest); repainted on its own, so the search box keeps its focus while typing
  function libHtml() {
    const A = window.BOARD_ART, q = st.sk.q.trim().toLowerCase(), c = st.sk.cat, dis = st.sk.busy ? ' disabled' : '';
    const hit = t => !q || t.toLowerCase().includes(q);
    const chip = (v, t) => '<button type="button" class="chip' + (c === v ? ' on' : '') + '" data-sk="cat" data-cat="' + esc(v) + '" aria-pressed="' + (c === v) + '">' + esc(t) + '</button>';
    const chips = '<div class="bskchips" role="group" aria-label="{{attr:board.stickers.cats}}">' + chip('all', '{{plain:board.stickers.all}}') + chip('drawn', '{{plain:board.stickers.drawn}}')
      + (A ? A.CATS.map(k => chip(k, CATS[k] || k)).join('') : '') + '</div>';
    const drawn = c === 'all' || c === 'drawn' ? Object.keys(SET).filter(k => hit(NAMES[k] + ' ' + k)).map(k => '<li><button type="button" class="bskb" data-sk="add" data-key="b:' + k + '"' + dis + '>'
      + '<span class="bskemo" aria-hidden="true">' + SET[k] + '</span><span class="small">' + esc(NAMES[k]) + '</span></button></li>') : [];
    const art = A && c !== 'drawn' ? A.LIST.filter(a => (c === 'all' || A.CATS[a[2]] === c) && hit(a[1] + ' ' + a[0])).map(a => '<li><button type="button" class="bskb" data-sk="add" data-key="a:' + esc(a[0]) + '" data-w="' + a[3] + '"' + dis + '>'
      + '<img alt="" loading="lazy" decoding="async"' + (a[0].startsWith('effects/') ? ' class="fx"' : '') + ' src="' + esc(artSrc(a[0])) + '"><span class="small">' + esc(a[1]) + '</span></button></li>') : [];
    const wait = A || c === 'drawn' ? '' : '<p class="small muted" role="status">' + (st.sk.artBad ? '{{board.stickers.artFailed}}' : '{{board.stickers.artLoading}}') + '</p>';
    return chips + (drawn.length || art.length ? '<ul class="bskset">' + drawn.join('') + art.join('') + '</ul>' : !wait ? '<p class="small muted">{{board.stickers.noMatch}}</p>' : '') + wait;
  }
  function paintLib() { const l = $('#bsklib'); if (l) l.innerHTML = libHtml(); }
  async function paintSk() {
    const p = $('#bskpanel'); if (!p || !st.sk.open) return;
    const s = selected(), I = st.sk.info, tok = (st.sk.own || []).length ? await token() : '';
    const q = document.activeElement && document.activeElement.id === 'bskq' ? document.activeElement : null, qs = q ? [q.selectionStart, q.selectionEnd] : null;
    const own = st.sk.own == null ? '<p class="small muted">{{board.stickers.ownLoading}}</p>'
      : !st.sk.own.length ? '<p class="small muted">{{board.stickers.ownEmpty}}</p>'
      : '<ul class="bskset">' + st.sk.own.map(k => '<li class="bskown"><button type="button" class="bskb" data-sk="add" data-key="u:' + esc(k.id) + '"' + (st.sk.busy ? ' disabled' : '') + '>'
        + '<img alt="" src="' + esc(picUrl(k.id, tok)) + '"><span class="small">' + esc(k.name || '{{plain:board.stickers.ownNoName}}') + '</span></button>'
        + (st.sk.ask === k.id ? '<button type="button" class="btn small danger" data-sk="forget" data-id="' + esc(k.id) + '">{{board.stickers.forgetSure}}</button>'
          : '<button type="button" class="btn small" data-sk="askforget" data-id="' + esc(k.id) + '">{{board.stickers.forget}}</button>') + '</li>').join('') + '</ul>';
    const tools = s ? '<div class="bsktools" role="group" aria-label="{{attr:board.stickers.selected}}"><p class="small"><span aria-hidden="true">' + esc(s.s.slice(0, 2) === 'b:' ? SET[s.s.slice(2)] : '🖼️') + '</span> ' + (s.s.slice(0, 2) === 'a:' ? esc(artName(s.s.slice(2))) : '{{board.stickers.selected}}') + '</p>'
      + '<div class="bskrow"><button type="button" class="btn small" data-sk="smaller"' + (s.w <= 0.5 ? ' disabled' : '') + '>{{board.stickers.smaller}}</button>'
      + '<button type="button" class="btn small" data-sk="bigger"' + (s.w >= MAX_W ? ' disabled' : '') + '>{{board.stickers.bigger}}</button>'
      + '<button type="button" class="btn small" data-sk="turn">{{board.stickers.turn}}</button>'
      + '<button type="button" class="btn small" data-sk="flip" aria-pressed="' + (s.fl === true) + '">{{board.stickers.flip}}</button>'
      + '<button type="button" class="btn small danger" data-sk="remove">{{board.stickers.remove}}</button></div></div>'
      : '<p class="small muted bhow">{{board.stickers.hint}}</p>';
    p.innerHTML = window.BoardHelp.head('{{board.stickers.title}}', 'data-sk="close"', { help: true })
      + tools + '<p class="small bskmsg' + (st.sk.msg && !st.sk.busy ? ' bad' : '') + '" role="status">' + esc(st.sk.msg) + '</p>'
      + '<h3 class="bskh">{{board.stickers.own}}</h3>' + own
      + '<div class="bskrow end"><button type="button" class="btn small" data-sk="pick"' + (st.sk.busy ? ' disabled' : '') + '>{{board.stickers.upload}}</button></div>'
      + (I ? '<p class="small muted bskquota">{{plain:board.stickers.storage used=' + MB(I.used) + ' quota=' + MB(I.quota) + '}}</p>' : '')
      + '<h3 class="bskh">{{board.stickers.set}}</h3><label class="bsclab"><span class="small muted">{{board.stickers.search}}</span>'
      + '<input id="bskq" type="search" autocomplete="off" enterkeyhint="search" placeholder="{{attr:board.stickers.searchHint}}" value="' + esc(st.sk.q) + '"></label>'
      + '<div id="bsklib">' + libHtml() + '</div>';
    if (q) { const n = $('#bskq'); if (n) { n.focus({ preventScroll: true }); n.setSelectionRange(qs[0], qs[1]); } }
  }

  // ── The DM's Scenes panel ───────────────────────────────────────────────────────────────────────────
  // unsure: a load had no answer (sw-register.js onceSend). Until a read of the list succeeds, a failed one says "may have
  // gone through", not "didn't", also with the panel closed and opened again; the read that succeeds takes a failed one's line away
  addEventListener('dt-recheck', () => { if (o && st.sc.items) list(); if (o && st.sk.own) ownList(); });
  async function list() {
    try { const r = await send('/api/board/scene', { op: 'list' }); st.sc.items = r.items || []; st.sc.undo = !!r.undo; st.sc.info = r; st.sc.unsure = false; if (st.sc.bad) { st.sc.bad = false; st.sc.msg = ''; } }
    catch (e) { st.sc.items = st.sc.items || []; st.sc.bad = true; st.sc.msg = st.sc.unsure ? '{{plain:common.once.unsure}}' : errText(e); }
    if (st.sc.open) paintSc();
  }
  async function scAct(body, done) {
    if (st.sc.busy) return;
    st.sc.busy = true; st.sc.bad = false; st.sc.msg = body.op === 'load' || body.op === 'undo' ? '{{plain:board.scenes.loading}}' : ''; paintSc();
    // a load and a save copy maps, so they get 30 s; a load sent twice must not put the scene over the one Undo (sw-register.js onceSend)
    try { const r = await (body.op === 'load' || (body.op === 'save' && !body.id) ? window.onceSend(o.pb, '/api/board/scene', Object.assign({ table: o.tid }, body), 30000) : send('/api/board/scene', body)); st.sc.msg = ''; if (done) await done(r); }
    catch (e) { st.sc.msg = errText(e); if (e && e.unsure) { st.sc.unsure = true; if (body.op === 'load') st.sc.loaded = ''; } }   // (which scene lies there now isn't known)
    st.sc.busy = false; await list();
  }
  async function laid(r) {
    o.take(r.board, r.fogged); await o.readMaps(); await o.readFight(); paint(true);
  }
  function scRow(s) {
    const open = st.sc.edit === s.id, ask = st.sc.ask;
    const what = '{{plain:board.scenes.holds maps=' + s.maps + ' tokens=' + s.tokens + ' stickers=' + s.stickers + '}}';
    let acts = '';
    if (ask === 'load:' + s.id) acts = '<p class="small">{{board.scenes.loadSure}}</p><div class="bskrow end"><button type="button" class="btn small" data-sc="no">{{board.scenes.cancel}}</button>'
      + '<button type="button" class="btn small primary" data-sc="load" data-id="' + esc(s.id) + '">{{board.scenes.loadYes}}</button></div>';
    else if (ask === 'over:' + s.id) acts = '<p class="small">{{board.scenes.overSure}}</p><div class="bskrow end"><button type="button" class="btn small" data-sc="no">{{board.scenes.cancel}}</button>'
      + '<button type="button" class="btn small primary" data-sc="over" data-id="' + esc(s.id) + '">{{board.scenes.overYes}}</button></div>';
    else if (ask === 'del:' + s.id) acts = '<p class="small">{{board.scenes.deleteSure}}</p><div class="bskrow end"><button type="button" class="btn small" data-sc="no">{{board.scenes.cancel}}</button>'
      + '<button type="button" class="btn small danger" data-sc="delete" data-id="' + esc(s.id) + '">{{board.scenes.deleteYes}}</button></div>';
    else acts = '<div class="bskrow end"><button type="button" class="btn small" data-sc="edit" data-id="' + esc(s.id) + '" aria-expanded="' + open + '">{{board.scenes.notes}}</button>'
      + '<button type="button" class="btn small primary" data-sc="askload" data-id="' + esc(s.id) + '"' + (st.sc.busy ? ' disabled' : '') + '>{{board.scenes.load}}</button></div>';
    const ed = !open ? '' : '<div class="bscedit"><label class="bsclab"><span class="small muted">{{board.scenes.nameLabel}}</span><input id="bscename" maxlength="60" autocomplete="off" value="' + esc(st.sc.ename) + '"></label>'
      + '<label class="bsclab"><span class="small muted">{{board.scenes.notesLabel}}</span><textarea id="bscenotes" maxlength="4000" rows="5">' + esc(st.sc.enotes) + '</textarea></label>'
      + '<div class="bskrow end"><button type="button" class="btn small danger" data-sc="askdel" data-id="' + esc(s.id) + '">{{board.scenes.delete}}</button>'
      + '<button type="button" class="btn small" data-sc="askover" data-id="' + esc(s.id) + '">{{board.scenes.over}}</button>'
      + '<button type="button" class="btn small primary" data-sc="saveedit" data-id="' + esc(s.id) + '">{{board.scenes.saveEdit}}</button></div></div>';
    return '<li class="bscrow"><div class="bscname"><span class="bscn">' + esc(s.name) + '</span><span class="small muted">' + esc(what) + '</span>'
      + (s.notes && !open ? '<span class="small bscnote">' + esc(s.notes.split('\n')[0].slice(0, 90)) + '</span>' : '') + '</div>' + acts + ed + '</li>';
  }
  function paintSc() {
    const p = $('#bscpanel'); if (!p || !st.sc.open) return;
    const f = document.activeElement, fid = f && p.contains(f) && f.id; let sel = null; if (fid) try { sel = [f.selectionStart, f.selectionEnd]; } catch (_) {}
    const I = st.sc.info, items = st.sc.items;
    const undo = st.sc.undo ? '<div class="bscundo"><p class="small">' + (st.sc.loaded ? esc('{{plain:board.scenes.loaded name=' + st.sc.loaded + '}}') : '{{board.scenes.undoThere}}') + '</p>'
      + '<button type="button" class="btn small" data-sc="undo"' + (st.sc.busy ? ' disabled' : '') + '>{{board.scenes.undo}}</button></div>' : '';
    const body = items == null ? '<p class="small muted">{{board.scenes.listLoading}}</p>'
      : !items.length ? '<p class="small muted">{{board.scenes.empty}}</p>' : '<ul class="bsclist">' + items.map(scRow).join('') + '</ul>';
    const add = '<div class="bscadd"><h3 class="bskh">{{board.scenes.newTitle}}</h3>'
      + '<label class="bsclab"><span class="small muted">{{board.scenes.nameLabel}}</span><input id="bscname" maxlength="60" autocomplete="off" enterkeyhint="done" value="' + esc(st.sc.name) + '"></label>'
      + '<label class="bsclab"><span class="small muted">{{board.scenes.notesLabel}}</span><textarea id="bscnotes" maxlength="4000" rows="3">' + esc(st.sc.notes) + '</textarea></label>'
      + '<p class="small muted bhow">{{board.scenes.notesPrivate}}</p>'
      + '<div class="bskrow end"><button type="button" class="btn small primary" data-sc="save"' + (st.sc.busy ? ' disabled' : '') + '>{{board.scenes.save}}</button></div></div>';
    p.innerHTML = window.BoardHelp.head('{{board.scenes.title}}', 'data-sc="close"', { help: true })
      + '<p class="small muted bhow">{{board.scenes.how}}</p>' + undo + body + add
      + (I ? '<p class="small muted bskquota">{{plain:board.scenes.storage used=' + MB(I.used) + ' quota=' + MB(I.quota) + ' n=' + I.n + ' max=' + I.max + '}}</p>' : '')
      + '<p class="small bskmsg' + (st.sc.msg && !st.sc.busy ? ' bad' : '') + '" role="status">' + esc(st.sc.msg) + '</p>';
    const n = fid && document.getElementById(fid); if (n && n !== f) { n.focus({ preventScroll: true }); if (sel && sel[0] !== null) try { n.setSelectionRange(sel[0], sel[1]); } catch (_) {} }
  }

  function toggle(which, on) {
    const P = which === 'sk' ? st.sk : st.sc, other = which === 'sk' ? 'sc' : 'sk';
    P.open = on === undefined ? !P.open : !!on; P.msg = ''; P.ask = '';
    if (P.open && st[other].open) toggle(other, false);   // one of the two at a time: they share the left side
    const p = $(which === 'sk' ? '#bskpanel' : '#bscpanel'), b = $(which === 'sk' ? '#bskbtn' : '#bscbtn');
    if (!p) return;
    p.hidden = !P.open; if (b) b.setAttribute('aria-pressed', String(P.open));
    if (which === 'sk') { if (!P.open) st.sel = ''; paint(true); if (P.open) { paintSk(); ownList(); loadArt(); } }
    else if (P.open) { paintSc(); list(); }
    if (!P.open && b && p.contains(document.activeElement)) b.focus({ preventScroll: true });
  }

  function onClick(e) {
    const k = e.target.closest('[data-sk]'), c = e.target.closest('[data-sc]');
    if (k) {
      const w = k.dataset.sk;
      if (w === 'toggle') toggle('sk');
      else if (w === 'close') toggle('sk', false);
      else if (w === 'add') addSticker(k.dataset.key, Number(k.dataset.w) || 1);
      else if (w === 'cat') { st.sk.cat = k.dataset.cat; paintLib(); const n = $('#bsklib [data-cat="' + k.dataset.cat + '"]'); if (n) n.focus({ preventScroll: true }); }
      else if (w === 'pick') $('#bskfile').click();
      else if (w === 'askforget') { st.sk.ask = k.dataset.id; paintSk(); }
      else if (w === 'forget') forget(k.dataset.id);
      else act(w);
      return;
    }
    if (!c) return;
    const w = c.dataset.sc, id = c.dataset.id;
    const it = (st.sc.items || []).find(x => x.id === id);
    if (w === 'toggle') toggle('sc');
    else if (w === 'close') toggle('sc', false);
    else if (w === 'no') { st.sc.ask = ''; paintSc(); }
    else if (w === 'askload' || w === 'askover' || w === 'askdel') { st.sc.ask = { askload: 'load:', askover: 'over:', askdel: 'del:' }[w] + id; paintSc(); }
    else if (w === 'edit') { st.sc.edit = st.sc.edit === id ? '' : id; st.sc.ename = it ? it.name : ''; st.sc.enotes = it ? it.notes : ''; st.sc.ask = ''; paintSc(); }
    else if (w === 'load') { st.sc.ask = ''; const name = it ? it.name : ''; scAct({ op: 'load', id }, async r => { st.sc.loaded = name; await laid(r); o.toast('{{plain:board.scenes.loadedToast}}'); }); }
    else if (w === 'undo') scAct({ op: 'undo' }, async r => { st.sc.loaded = ''; await laid(r); o.toast('{{plain:board.scenes.undone}}'); });
    else if (w === 'delete') { st.sc.ask = ''; st.sc.edit = ''; scAct({ op: 'delete', id }); }
    else if (w === 'over') { st.sc.ask = ''; scAct({ op: 'save', id, name: it ? it.name : '' }, () => o.toast('{{plain:board.scenes.saved}}')); }
    else if (w === 'saveedit') scAct({ op: 'edit', id, name: st.sc.ename, notes: st.sc.enotes }, () => { st.sc.edit = ''; o.toast('{{plain:board.scenes.edited}}'); });
    else if (w === 'save') {
      if (!st.sc.name.trim()) { st.sc.msg = '{{plain:board.scenes.nameFirst}}'; paintSc(); const x = $('#bscname'); if (x) x.focus(); return; }
      scAct({ op: 'save', name: st.sc.name, notes: st.sc.notes }, () => { st.sc.name = st.sc.notes = ''; o.toast('{{plain:board.scenes.saved}}'); });
    }
  }
  function onKey(e) {
    // Delete or Backspace: the picked sticker (#538 job 2), not while typing
    if ((e.key === 'Delete' || e.key === 'Backspace') && st.sk.open && st.sel && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) { e.preventDefault(); e.stopPropagation(); act('remove'); return; }
    if (e.key !== 'Escape') return;
    for (const w of ['sk', 'sc']) { const P = st[w], p = $(w === 'sk' ? '#bskpanel' : '#bscpanel');
      if (P.open && p && p.contains(document.activeElement)) { e.stopPropagation(); toggle(w, false); return; } }
  }

  function mount(opts) {
    if (o) return;
    o = opts;
    layer();
    if (window.BOARD) window.BOARD.fx.on('draw', () => paint());
    paint();
    if (!o.isDm() || o.tablet) return;   // the tablet and players: the stickers only
    if (window.BOARD) window.BOARD.stickerPress(onDown, dragStop);
    // the right-click and long-press menu (#538 job 2): the topmost sticker under the pointer
    if (window.BOARD && window.BOARD.menu) window.BOARD.menu.add(h => {
      const s = (o.stickers() || []).slice().reverse().find(x => h.q.x >= x.x && h.q.y >= x.y && h.q.x <= x.x + x.w && h.q.y <= x.y + x.w);
      if (!s || !window.BOARD.state().live) return null;
      const go = w => () => { act(w, s); };
      // Edit map (#538 job 3): the Stickers panel, this one picked
      const edit = () => { const btn = $('#bskbtn'); if (btn && btn.getAttribute('aria-pressed') !== 'true') btn.click(); st.sel = s.id; paint(true); paintSk(); };
      return { title: nameOf(s), edit, room: true, items: [['bigger', '{{plain:board.menu.bigger}}'], ['smaller', '{{plain:board.menu.smaller}}'], ['turn', '{{plain:board.stickers.turn}}'],
        ['flip', '{{plain:board.stickers.flip}}'], ['duplicate', '{{plain:board.menu.duplicate}}'], ['remove', '{{plain:board.menu.remove}}']].map(([w, t]) => ({ t, run: go(w) })) };
    });
    const dm = $('#bbar .bdm'); if (!dm) return;
    const mk = (id, act, emo, label) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'bb'; b.id = id; b.setAttribute('aria-pressed', 'false');
      b.dataset[act] = 'toggle'; b.innerHTML = '<span aria-hidden="true">' + emo + '</span><span class="blab">' + label + '</span>'; return b; };
    dm.insertBefore(mk('bscbtn', 'sc', '🎬', '{{board.scenes.button}}'), dm.querySelector('#block'));
    dm.insertBefore(mk('bskbtn', 'sk', '🧩', '{{board.stickers.button}}'), dm.querySelector('#block'));
    for (const [id, label] of [['bskpanel', '{{attr:board.stickers.title}}'], ['bscpanel', '{{attr:board.scenes.title}}']]) {
      const p = document.createElement('section'); p.id = id; p.className = 'bpanel bscpanel'; p.hidden = true; p.setAttribute('aria-label', label); ($('#board') || document.body).appendChild(p);   // in #board, under the rail's flyouts (#538)
    }
    const file = document.createElement('input'); file.type = 'file'; file.id = 'bskfile'; file.accept = 'image/jpeg,image/png,image/webp'; file.hidden = true;
    file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; upload(f); });
    document.body.appendChild(file);
    document.addEventListener('click', onClick);
    document.addEventListener('input', e => {
      const id = e.target.id;
      if (id === 'bskq') { st.sk.q = e.target.value; paintLib(); }
      else if (id === 'bscname') st.sc.name = e.target.value; else if (id === 'bscnotes') st.sc.notes = e.target.value;
      else if (id === 'bscename') st.sc.ename = e.target.value; else if (id === 'bscenotes') st.sc.enotes = e.target.value;
    });
    document.addEventListener('keydown', onKey, true);
  }
  window.BoardScenes = Object.freeze({ mount });
})();
