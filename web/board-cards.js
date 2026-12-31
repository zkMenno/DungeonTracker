// Web app: cards on the map-mode board (#697, for #679 and #689; spec: project doc claude/canvas-cards-spec.md; server:
// server/pb_hooks/board_cards.pb.js + board_cards.js; data: board_cards). Notes, NPC portraits and handouts the DM puts
// on the map, hidden until the DM shows them.
// What it does: draws the board's cards in #bcards (web/board.js puts that layer over the fog and under the tokens, so
// players see a shown card even in fog: Menno's call, the Show item says so). A tap or click opens a card full screen
// in the handout viewer's look (web/board-handouts.css); a handout card opens the handout itself. The DM and the seated
// co-DM get the card's menu (BOARD.menu.add: Show or Hide, Size, Remove) and, in Edit map, "Add a note / an NPC / a
// handout here" on the map; there they also drag a card, and the move is sent once, on the drop. Remove keeps its way
// back for ↶ (BOARD.menu.removed): the card comes back hidden, then shown again if it was.
// Treasure chests (#944; the chest itself: DM Tools, web/dm-chests.js, and the sheets, src/engine/23d-chests.js): a card of
// kind chest shows a chest of the table on the map, closed or open. The DM adds one that isn't handed out ("Add a chest
// here"); Show also places it. A tap opens its viewer (POST /api/board/chest): the DM and a seated player can open the
// chest there, and a player takes items and puts them back, on the sheet's own routes. When a chest this page saw closed
// is opened, the viewer opens by itself on every board but the DM's and the co-DM's: the table screen and the stream show
// the moment (read only: the server gives them names and counts). It is followed by its chest (ref), not its card, so a
// loaded scene (new cards) neither closes nor opens it. Hand out closes it. The stream, where nobody can, closes it 20 s
// after the last change.
// Why its own file: the board (web/board.js) only mounts it, as the handouts: BoardCards.mount({tid, pb, board, isDm,
// ownDm, fileToken, editing, asset, link, stream, mine, mineName}). link: a table screen or stream; mine: your character. Live: the server pings dt/cards/<board> (no content) and this page reads the list again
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
  const st = { items: [], view: '', nopic: new Set(),   // nopic: NPC cards whose picture route said no (no upload)
    ref: '', chest: null, was: new Map(), busy: false, msg: '', live: true, opening: false };   // the chest on screen (ref) and what the server gave of it; was: each chest's state at the last read
  const B = () => window.BOARD;
  const live = () => !!(B() && B().state().live);
  const nameOf = c => c.title || (c.kind === 'note' ? '{{plain:board.cards.note}}' : c.kind === 'chest' ? '{{plain:board.cards.chest}}' : '{{plain:board.cards.card}}');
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
      const same = st.ref && st.items.find(c => c.kind === 'chest' && c.ref === st.ref);
      if (same) st.view = back = same.id;   // the chest's card is a new one (a scene loaded): its viewer stays
      if (st.view && !st.items.some(c => c.id === st.view)) closeView();   // hidden or removed while open
      paint(); chests();
    } catch (_) { /* offline or refused: the cards stay as they were; the next ping or reconnect reads again */ }
    loading = false;
    if (again) { again = false; load(); }
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(load, 300); };
  addEventListener('dt-recheck', () => { if (o) load(); });   // a card without an answer

  // the chests after a read: the open viewer follows its own; one just opened comes up by itself (not on the DM's boards)
  function chests() {
    const was = st.was, list = st.items.filter(c => c.kind === 'chest');
    st.was = new Map(list.map(c => [c.ref, c.text]));
    const c = st.ref && list.find(x => x.ref === st.ref);
    if (c && c.text === 'done' && was.get(c.ref) === 'open') { closeView(); B().toast(picks() ? '{{plain:board.cards.chestGiven name=' + c.title + '}}' : '{{plain:board.cards.chestGivenAll name=' + c.title + '}}'); }
    else if (c) readChest();
    const now = list.find(x => x.text === 'open' && was.get(x.ref) === 'placed' && x.ref !== st.ref);
    if (now && !o.isDm()) window.BoardHandouts.whenFree(() => { const x = st.items.find(y => y.ref === now.ref); if (x && x.text === 'open') { st.opening = true; openView(x.id); } });
  }

  // ── Drawing ───────────────────────────────────────────────────────────────────────
  function inner(c) {
    const hid = c.shown ? '' : '<span class="bchid">{{board.cards.hidden}}</span>';
    if (c.kind === 'npc') return hid + '<span class="bcpic" data-pic="' + esc(c.id) + '"></span><span class="bct">' + esc(c.title) + '</span>' + (c.text ? '<span class="bcx">' + esc(c.text) + '</span>' : '');
    if (c.kind === 'chest') return '<img class="bcart" alt="" draggable="false" src="' + esc(chestArt(c.text === 'open' || c.text === 'done')) + '"><span class="bct">' + esc(nameOf(c)) + '</span>' + hid + (c.text === 'done' ? '<span class="bchid">{{board.cards.chestDone}}</span>' : '');
    if (c.kind === 'handout') return hid + '<span class="bct"><span class="emo" aria-hidden="true">📜</span> ' + esc(c.title || '{{plain:board.cards.handout}}') + '</span>';
    return hid + '<span class="bcx">' + esc(c.text) + '</span>';
  }
  // a chest on the map: the painted chest, closed or open, and its name
  const chestArt = open => o.asset('/art/tokens/props/' + (open ? 'chest-open' : 'chest-dungeon') + '.webp');
  const chestSays = c => c.text === 'open' ? '{{plain:board.cards.chestIsOpen name=' + nameOf(c) + '}}' : c.text === 'done' ? '{{plain:board.cards.chestIsDone name=' + nameOf(c) + '}}' : '{{plain:board.cards.chestIsClosed name=' + nameOf(c) + '}}';
  function paint() {
    const box = $('#bcards'); if (!box || !o) return;
    const f = document.activeElement, fid = f && box.contains(f) ? f.dataset.id : '';
    box.innerHTML = st.items.map(c => '<button type="button" class="bcard ' + esc(c.kind) + (c.kind === 'chest' && c.text === 'done' ? ' done' : '') + (c.shown ? '' : ' hid') + '" data-id="' + esc(c.id) + '" aria-haspopup="dialog"' + (c.kind === 'chest' ? ' aria-label="' + esc(chestSays(c) + (c.shown ? '' : ' {{plain:board.cards.hidden}}')) + '"' : '') + ' style="transform:translate(' + (+c.x || 0) + 'px,' + (+c.y || 0) + 'px);width:' + (+c.w || 240) + 'px;--fs:' + Math.max(12, Math.round((+c.w || 240) / 16)) + 'px">' + inner(c) + '</button>').join('');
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
    back = id; st.view = id; st.ref = ''; st.chest = null;
    if (c.kind === 'chest') { st.ref = c.ref; st.msg = ''; paintChest(true); readChest(); return; }
    const v = shell('<h2 id="bcvt" class="bhovt' + (c.title ? '' : ' sr') + '">' + esc(nameOf(c)) + '</h2>'
      + (c.kind === 'npc' ? '<div class="bhopic"><span class="bcpic big" id="bcvpic"></span></div>' + (c.text ? '<p class="bholine">' + esc(c.text) + '</p>' : '') : '<p class="bhotext">' + esc(c.text) + '</p>')
      + '<div class="bhovbtns"><button type="button" class="btn primary" data-bc="shut">{{board.cards.close}}</button></div>');
    v.querySelector('[data-bc="shut"]').focus({ preventScroll: true });
    if (c.kind === 'npc') face($('#bcvpic'), c);
  }
  function closeView() {
    const v = $('#bcview'); if (!v || v.hidden) return;
    v.hidden = true; v.innerHTML = ''; st.view = ''; st.ref = ''; st.chest = null; st.opening = false; clearTimeout(streamT);
    const el = back && $('#bcards .bcard[data-id="' + back + '"]'); back = '';
    (el || $('#bstage')).focus({ preventScroll: true });   // back to the map
  }

  // ── A chest's viewer (#944) ─────────────────────────────────────────────────────────────
  let asked = 0, streamT = null;
  // what is in it, as this board may see it; a late answer (another chest by now, or a newer read) is dropped
  async function readChest() {
    const ref = st.ref, n = ++asked;
    clearTimeout(streamT); if (o.stream()) streamT = setTimeout(closeView, window.DT_CHEST_MS || 20000);
    try { const r = await o.pb.send('/api/board/chest', { method: 'POST', body: { table: o.tid, card: st.view, char: o.mine() }, requestKey: null });
      if (n !== asked || st.ref !== ref) return; if (!st.chest) st.msg = ''; st.chest = r.chest; }
    catch (e) { if (n !== asked || st.ref !== ref) return; if (!st.chest) st.msg = B().errText(e); }
    paintChest();
  }
  const picks = () => !o.link && !!o.mine();   // a seated player's board, with their character
  function chestItem(ch, x) {
    const by = ch.picks.filter(p => p.i === x.i), mine = by.some(p => p.mine), name = String((x.item || {}).name || ''), gone = x.gone || !name;
    const who = by.map(p => p.who || '{{plain:board.cards.chestTaken}}').join(', ');
    const body = '<span class="bchn">' + (gone ? '{{board.cards.chestGone}}' : esc(name)) + '</span>'
      + (x.qty > 1 && !gone ? '<span class="bchs">' + esc('{{plain:board.cards.chestLeft left=' + x.left + ' of=' + x.qty + '}}') + '</span>' : '') + (who ? '<span class="bchs">' + esc(who) + '</span>' : '');
    if (!picks() || ch.state !== 'open') return '<li class="bchit">' + body + '</li>';
    const full = ch.mode === 'each' ? ch.picks.some(p => p.mine) : ch.mode === 'choose' && ch.picks.length >= ch.n;
    const off = !live() || st.busy || gone || (!mine && (!(x.left > 0) || full));
    return '<li><button type="button" class="bchit' + (mine ? ' mine' : '') + '" data-bc="pick" data-i="' + x.i + '" aria-pressed="' + mine + '"' + (off ? ' disabled' : '') + '><span class="bcht">' + body + '</span>' + (off ? '' : '<span class="bchgo">' + (mine ? '{{board.cards.chestPut}}' : '{{board.cards.chestTake}}') + '</span>') + '</button></li>';
  }
  function paintChest(first) {
    const c = st.items.find(x => x.id === st.view), ch = st.chest; if (!c || !st.ref) return;
    const v = $('#bcview'), f = document.activeElement, key = !first && f && v.contains(f) ? f.dataset.bc + (f.dataset.i || '') : '', top = (v.querySelector('.bchbody') || {}).scrollTop || 0;
    const state = ch ? ch.state : c.text, open = state === 'open' || state === 'done';
    const may = !open && !o.link && (o.ownDm() || !!o.mine());
    if (st.shut && open && !first) st.opening = true;   // opened while this viewer showed it closed
    st.shut = !open; st.live = live();
    const coins = ch && ch.coins ? ['pp', 'gp', 'ep', 'sp', 'cp'].filter(k => ch.coins[k] > 0).map(k => ch.coins[k] + ' ' + k).join(', ') : '';
    const how = !ch ? '' : ch.mode === 'each' ? '{{plain:board.cards.chestEach}}' : ch.mode === 'party' ? '{{plain:board.cards.chestParty}}' : '{{plain:board.cards.chestChoose n=' + ch.n + ' left=' + Math.max(0, ch.n - ch.picks.length) + '}}';
    const line = !open ? (may ? '{{plain:board.cards.chestTap}}' : '{{plain:board.cards.chestShut}}') : state === 'done' ? '{{plain:board.cards.chestGivenLine}}'
      : !ch ? (st.msg ? '' : '{{plain:board.cards.chestLoading}}') : picks() ? how + ' {{plain:board.cards.chestFor name=' + (o.mineName() || '{{plain:board.cards.chestYou}}') + '}}' : how + (o.isDm() ? ' {{plain:board.cards.chestDm}}' : '');
    shell('<h2 id="bcvt" class="bhovt">' + esc(nameOf(c)) + '</h2><div class="bchbody' + (st.opening && open && ch ? ' opening' : '') + '"><img class="bchart" alt="" src="' + esc(chestArt(open)) + '">'
      + (line ? '<p class="bchline">' + esc(line) + '</p>' : '')
      + (ch && open ? (ch.items && ch.items.length ? '<ul class="bchits">' + ch.items.map(x => chestItem(ch, x)).join('') + '</ul>' : coins ? '' : '<p class="bchline">{{board.cards.chestEmpty}}</p>')
        + (coins ? '<p class="bchcoins">' + esc('{{plain:board.cards.chestCoins coins=' + coins + '}}') + '</p>' : '') : '')
      + '</div><p class="small dmmsg' + (st.msg ? ' bad' : '') + '" role="status">' + (st.live || !(may || (picks() && state === 'open')) ? esc(st.msg) : '{{board.cards.chestOffline}}') + '</p>'
      + (o.stream() ? '' : '<div class="bhovbtns"><button type="button" class="btn' + (may || (picks() && state === 'open') ? '' : ' primary') + '" data-bc="shut">{{board.cards.close}}</button>'
        + (may ? '<button type="button" class="btn primary" data-bc="open"' + (st.live && !st.busy ? '' : ' disabled') + '>{{board.cards.chestOpen}}</button>' : '') + '</div>'));
    if (open && ch) st.opening = false;   // the opening plays once, with what is in it
    v.querySelector('.bchbody').scrollTop = top;
    const at = n => n && !n.disabled && n, again = key && [...v.querySelectorAll('[data-bc]')].find(b => b.dataset.bc + (b.dataset.i || '') === key);
    const n = at(again) || ((first || key) && (at(v.querySelector('[data-bc="open"]')) || v.querySelector('[data-bc="shut"]'))); if (n) n.focus({ preventScroll: true });
  }
  // open it, take an item or put one back: the sheet's own routes (server/pb_hooks/chests.pb.js); a refusal says why here
  async function chestDo(what, i) {
    const ref = st.ref; if (!ref || st.busy || !live()) return;
    const on = what === 'pick' && !st.chest.picks.some(p => p.i === i && p.mine);
    st.busy = true; st.msg = ''; asked++;
    let r = null, bad = '';
    try { r = await o.pb.send('/api/chests/' + encodeURIComponent(ref) + '/' + what, { method: 'POST', body: what === 'open' ? { char: o.mine() } : { char: o.mine(), i, on }, requestKey: null }); }
    catch (e) { bad = B().errText(e); }
    st.busy = false; if (st.ref !== ref) return;
    st.msg = bad; if (r) st.chest = r.chest;
    paintChest(); if (bad) readChest();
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
  // a new card: a press without an answer makes one (#1207, sw-register.js onceSend)
  const api = body => { const b = Object.assign({ table: o.tid }, body); return body.op === 'add' ? window.onceSend(o.pb, '/api/board/cards', b) : o.pb.send('/api/board/cards', { method: 'POST', body: b, requestKey: null }); };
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
  // a chest of the table that isn't on the map yet and still has its loot
  async function chestList(hit) {
    let list = [];
    try { list = (await o.pb.send('/api/chests?table=' + encodeURIComponent(o.tid), { requestKey: null })).chests || []; } catch (e) { fail(e); return; }
    list = list.filter(c => c.state !== 'done' && !st.items.some(x => x.kind === 'chest' && x.ref === c.id));
    if (!list.length) { B().toast('{{plain:board.cards.noChests}}'); return; }
    window.BoardMenu.open({ x: hit.sx, y: hit.sy, sheet: sheet(), title: '{{plain:board.cards.addChest}}', items: list.map(c => ({ t: c.name, run: () => add(hit.w, { kind: 'chest', ref: c.id, w: width(3), x: Math.round(hit.w.x - width(3) / 2) }) })) });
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
      c.shown ? { t: '{{plain:board.cards.hide}}', h: c.kind === 'chest' ? '{{plain:board.cards.chestHideHelp}}' : undefined, run: () => act({ op: 'hide', id: c.id }) }
        : { t: '{{plain:board.cards.show}}', h: c.kind === 'chest' ? '{{plain:board.cards.chestShowHelp}}' : '{{plain:board.cards.showHelp}}', run: () => act({ op: 'show', id: c.id }) },
      { t: '{{plain:board.cards.size}}', run: () => window.BoardMenu.open({ x: hit.sx, y: hit.sy, sheet: sheet(), title: '{{plain:board.cards.size}}',
        items: SIZES.map(([k, n]) => ({ t: k === 'small' ? '{{plain:board.cards.small}}' : k === 'medium' ? '{{plain:board.cards.medium}}' : '{{plain:board.cards.large}}', run: () => act({ op: 'size', id: c.id, w: width(n) }) })) }) },
      { t: '{{plain:board.cards.remove}}', run: () => remove(c) }] };
    if (!o.editing()) return null;
    // the empty map in Edit map: added after the map's own items (web/board.js menuFor, `also`)
    if (st.items.length >= MAX) return { also: [] };
    return { also: [{ t: '{{plain:board.cards.addNote}}', run: () => noteForm(hit.w) }]
      .concat(o.ownDm() ? [{ t: '{{plain:board.cards.addNpc}}', run: () => npcs(hit) }] : [])   // the co-DM's NPCs aren't the table's (D3)
      .concat([{ t: '{{plain:board.cards.addHandout}}', run: () => handouts(hit) }, { t: '{{plain:board.cards.addChest}}', run: () => chestList(hit) }]) };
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
    if (b) { if (b.dataset.bc === 'shut') closeView(); else if (b.dataset.bc === 'place') placeNote(); else if (b.dataset.bc === 'open') chestDo('open'); else if (b.dataset.bc === 'pick') chestDo('pick', +b.dataset.i); return; }
    if (e.target.id === 'bcview') { closeView(); return; }
    const el = e.target.closest('#bcards .bcard'); if (el && e.detail === 0) openView(el.dataset.id);   // Enter or Space on a card (a pointer's tap: onUp)
  }
  function onKey(e) {
    const v = $('#bcview');
    if (v && !v.hidden) {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeView(); }
      else if (e.key === 'Tab') { const f = [...v.querySelectorAll('button:not(:disabled),textarea')]; const i = f.indexOf(document.activeElement);   // focus stays in the viewer
        e.preventDefault(); if (f.length) f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus(); }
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
    if (B()) B().fx.on('draw', () => { if (st.ref && live() !== st.live) paintChest(); });   // a chest's buttons follow the connection
    const bid = o.board();
    if (bid) o.pb.realtime.subscribe('dt/cards/' + bid, soon).catch(() => {});
    o.pb.realtime.subscribe('PB_CONNECT', soon).catch(() => {});
    load();
  }
  window.BoardCards = Object.freeze({ mount });
})();
