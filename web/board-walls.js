// Web app: walls, doors and light on the map board (#481; spec W1-4 in the project doc claude/board-best-spec.md; the
// server: server/pb_hooks/board_walls.js and board_hooks.js walls, door, tlight). Loaded by web/board.js with one line at
// its seam (BoardWalls.mount), on every board.
// What it does:
//   • 🧱 Walls in the bottom bar (the DM and co-DM): a row of tools. Wall, Door and Window: tap where a line starts and
//     tap again for each corner (Escape, a double tap or Finish ends it; a door or window ends after one stretch). Ends
//     snap to an end already there, else to a square's corner when close. Light: a tap drops a light (6 m bright,
//     12 m dim) on the map. Edit: tap a line or a light to pick it, drag its ends, change its kind, a door's state
//     (Closed, Open, Locked) or a light's reach, or delete it. Token lights: the light each token carries.
//   • Doors: a small door mark at every door for everyone at the table (the DM sees the wall lines too; players and the
//     table's screen see only the door marks: Menno, 28 Nov). A tap opens or closes it, on a locked map too; a locked
//     door says "Locked" unless you're the DM. A door under fog doesn't show to players. A spectator sees no marks.
//     Since #770 the server enforces it: players and the screen get only boards.doors (the doors they may see), never
//     the walls or lights; the DM's walls come from POST /api/board/walls {table} (web/board.js readMaps).
//   • Map files (#482): a Universal VTT export (.dd2vtt, .uvtt, .df2vtt) dropped on the board or picked in Maps comes in
//     with its walls, doors, lights and grid (importVtt below; the server: server/board_vtt.go).
//   • 🔥 Light (a seated player whose character is on the map): the light their own token carries (Menno, 28 Nov).
// Nothing here moves a token: walls never block moves (flexible rules). Reveal around heroes reads the walls on the
// server. Wall edits and door taps are in the shared Undo (the board's ↶); stepText words its toast.
// Data: board.js's own board and maps (BOARD.walls(), its fx events 'board' and 'maps'; #525: this file read the board
// and the maps a second time on every open, reconnect and map change): board_maps.walls and .lights (the DM-like),
// boards.doors (everyone else, #770), boards.tlights. board.js reads the maps again when boards.wv changes (a wall, door or light edit).
// Speed (#265's frame-rate bar): one SVG and one layer of buttons in world space inside #bworld, so panning and zooming
// never redraws them; only the door marks' size follows the zoom (a CSS variable). Nothing animates.
// Globals: window.BoardWalls {mount(ctx), stepText(dir, entry, who)}. Needs window.BOARD (web/board.js).
(() => {
  'use strict';
  const B = window.BOARD; if (!B) return;
  const $ = s => document.querySelector(s);
  const SVGNS = 'http://www.w3.org/2000/svg';
  const st = { ctx: null, maps: [], tl: {}, open: false, tool: '', chain: null, sel: null, drag: null, mine: false, panel: '', lastTap: null, busy: false };
  const S = () => B.state();
  const isDm = () => !!S().isDm;
  const guest = () => !!(B.draw && B.draw.guest());
  const spectator = () => { const r = st.ctx && st.ctx.pb.authStore.record; return !!(r && r.collectionName === 'board_guests' && r.kind === 'spectator'); };
  const errText = B.errText;   // the board's (#525)
  const id4 = () => Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  const PRESETS = [[6, 12, '{{board.walls.torch}}'], [9, 18, '{{board.walls.lantern}}'], [1.5, 3, '{{board.walls.candle}}'], [12, 24, '{{board.walls.bright}}']];
  const radiusText = (b, d) => '{{plain:board.walls.radius bright=' + B.dist(b) + ' dim=' + B.dist(d) + '}}';

  // ── Data ─────────────────────────────────────────────────────────────────────────────────────────────
  const shown = () => st.maps.filter(m => isDm() || !m.hidden);
  // board.js's board (token lights, fog) and maps (walls, lights), copied: this file edits its maps in place until the
  // next read brings the server's
  // Players and the table's screen get no walls or lights at all (#770): only the doors the server lets them see
  // (boards.doors: outside fog, on shown maps), which stand in for each map's walls here, so taps and the menu work as before
  function takeBoard() { const w = B.walls(); st.tl = w.tl || {}; if (!isDm()) takeMaps(); else { draw(); paint(); } }
  function takeMaps() {
    const doors = B.walls().doors || {};
    st.maps = B.walls().maps.map(m => ({ id: m.id, w: +m.w || 1, h: +m.h || 1, x: +m.x || 0, y: +m.y || 0, scale: +m.scale || 1, hidden: !!m.hidden,
      walls: isDm() ? (Array.isArray(m.walls) ? m.walls.slice() : []) : (Array.isArray(doors[m.id]) ? doors[m.id] : []).map(d => ({ i: d.i, a: d.a, k: 'd', s: d.s })),
      lights: isDm() && Array.isArray(m.lights) ? m.lights.slice() : [] }));
    if (st.sel && !findSel()) st.sel = null;
    draw(); paint();
  }
  const readMaps = () => st.ctx.readMaps();   // board.js reads them; its 'maps' event brings them here
  async function send(path, body) {
    const r = await st.ctx.pb.send('/api/board/' + path, { method: 'POST', body: Object.assign({ table: st.ctx.tid }, body), requestKey: null });
    if (r && r.board) st.ctx.take(r.board, r.fogged);   // board.js takes the answer (and reads the maps when wv moved)
    return r;
  }
  function mapAt(wx, wy) {   // the topmost shown map under a world point
    const list = shown().filter(m => !m.hidden || isDm());
    for (let i = list.length - 1; i >= 0; i--) { const m = list[i], lx = (wx - m.x) / m.scale, ly = (wy - m.y) / m.scale; if (lx >= 0 && ly >= 0 && lx <= m.w && ly <= m.h) return m; }
    return null;
  }
  const toMap = (m, wx, wy) => [Math.round((wx - m.x) / m.scale), Math.round((wy - m.y) / m.scale)];
  const toWorld = (m, px, py) => [m.x + px * m.scale, m.y + py * m.scale];

  // ── Drawing ──────────────────────────────────────────────────────────────────────────────────────────
  function layers() {
    const w = $('#bworld'); if (!w) return null;
    let svg = $('#bwalls'), doors = $('#bdoors');
    if (!svg) {
      svg = document.createElementNS(SVGNS, 'svg'); svg.id = 'bwalls'; svg.setAttribute('class', 'bwalls'); svg.setAttribute('aria-hidden', 'true');
      const at = $('#bfx'); if (at && at.parentNode === w) w.insertBefore(svg, at); else w.appendChild(svg);
    }
    if (!doors) {
      doors = document.createElement('div'); doors.id = 'bdoors'; doors.className = 'bdoors';
      const at = $('#btokens'); if (at && at.parentNode === w) w.insertBefore(doors, at.nextSibling); else w.appendChild(doors);
      doors.addEventListener('pointerdown', onDoorDown);
      doors.addEventListener('click', onDoorClick);
    }
    return { svg, doors };
  }
  const el = (n, a) => { const e = document.createElementNS(SVGNS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
  function zoomVars() {
    if (!$('#bwalls')) return;
    const z = Math.max(0.05, B.view.get().z), L = layers(); if (!L) return;
    for (const n of [L.svg, L.doors]) { n.style.setProperty('--iz', String(1 / z)); n.style.setProperty('--sq', B.geom.sq + 'px'); }
  }
  // the layers are made the first time there's something to show (a board without walls keeps #bworld as it was)
  const anything = () => st.open || !!st.chain || st.maps.some(m => m.walls.length || m.lights.length) || Object.keys(st.tl).length > 0;
  function draw() {
    if (!$('#bwalls') && !anything()) return;
    const L = layers(); if (!L) return;
    zoomVars();
    const dm = isDm(), editing = st.open && dm;
    L.svg.textContent = '';
    L.svg.classList.toggle('editing', editing);
    if (dm) for (const m of shown()) {
      for (const w of m.walls) {
        const [x1, y1] = toWorld(m, w.a[0], w.a[1]), [x2, y2] = toWorld(m, w.a[2], w.a[3]);
        const sel = st.sel && st.sel.map === m.id && st.sel.i === w.i;
        L.svg.appendChild(el('line', { x1, y1, x2, y2, class: 'bw k' + w.k + (w.k === 'd' ? ' s' + (w.s || 'c') : '') + (sel ? ' sel' : '') + (m.hidden ? ' hid' : '') }));
      }
      if (editing) for (const l of m.lights) {
        const [x, y] = toWorld(m, l.x, l.y), u = B.geom.sq / 1.5, sel = st.sel && st.sel.map === m.id && st.sel.l === l.i;
        L.svg.appendChild(el('circle', { cx: x, cy: y, r: l.d * u, class: 'blight dim' + (sel ? ' sel' : '') }));
        L.svg.appendChild(el('circle', { cx: x, cy: y, r: Math.max(1, l.b * u), class: 'blight bright' }));
      }
    }
    // the light the DM's tokens carry, while editing (players see their own torch through the fog it lifts)
    if (editing) for (const t of S().tokens) { const l = st.tl[t.id]; if (!l) continue; const c = B.geom.sqToWorld(t.x + (t.sz || 1) / 2, t.y + (t.sz || 1) / 2), u = B.geom.sq / 1.5;
      L.svg.appendChild(el('circle', { cx: c.x, cy: c.y, r: l.d * u, class: 'blight dim tok' })); }
    // the line being drawn
    if (st.chain && st.chain.pts.length) {
      const m = st.maps.find(x => x.id === st.chain.map);
      if (m) { const pts = st.chain.pts.map(p => toWorld(m, p[0], p[1]).join(',')).join(' ');
        L.svg.appendChild(el('polyline', { points: pts, class: 'bw draft k' + st.chain.k }));
        const [x, y] = toWorld(m, st.chain.pts[st.chain.pts.length - 1][0], st.chain.pts[st.chain.pts.length - 1][1]);
        L.svg.appendChild(el('circle', { cx: x, cy: y, r: 6, class: 'bwdot' })); }
    }
    // the picked line's ends (drag handles) and a picked light
    drawHandles(L);
    drawDoors(L.doors);
  }
  function drawHandles(L) {
    for (const h of L.doors.querySelectorAll('.bwh')) h.remove();
    if (!st.open || !isDm() || !st.sel) return;
    const m = st.maps.find(x => x.id === st.sel.map); if (!m) return;
    const ends = [];
    if (st.sel.i) { const w = m.walls.find(x => x.i === st.sel.i); if (w) { ends.push([w.a[0], w.a[1], 0]); ends.push([w.a[2], w.a[3], 1]); } }
    if (st.sel.l) { const l = m.lights.find(x => x.i === st.sel.l); if (l) ends.push([l.x, l.y, 'l']); }
    for (const [px, py, k] of ends) {
      const [x, y] = toWorld(m, px, py), h = document.createElement('button');
      h.type = 'button'; h.className = 'bwh'; h.dataset.end = String(k); h.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      h.setAttribute('aria-label', k === 'l' ? '{{attr:board.walls.dragLight}}' : '{{attr:board.walls.dragEnd}}');
      L.doors.appendChild(h);
    }
  }
  function drawDoors(box) {
    for (const d of box.querySelectorAll('.bdoor')) d.remove();
    if (spectator()) return;
    const dm = isDm();
    for (const m of shown()) for (const w of m.walls) {
      if (w.k !== 'd') continue;
      const mx = (w.a[0] + w.a[2]) / 2, my = (w.a[1] + w.a[3]) / 2;
      if (st.open && dm && st.sel && st.sel.map === m.id && st.sel.i === w.i) continue;   // picked: its handles take the place
      const [x, y] = toWorld(m, mx, my), s = w.s || 'c', b = document.createElement('button');
      b.type = 'button'; b.className = 'bdoor s' + s + (m.hidden ? ' hid' : ''); b.dataset.map = m.id; b.dataset.id = w.i;
      b.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      b.setAttribute('aria-label', s === 'o' ? '{{attr:board.walls.doorOpen}}' : s === 'l' ? '{{attr:board.walls.doorLocked}}' : '{{attr:board.walls.doorClosed}}');
      b.innerHTML = '<span aria-hidden="true">' + (s === 'l' ? '🔒' : '🚪') + '</span>';
      box.appendChild(b);
    }
  }

  // ── Doors ────────────────────────────────────────────────────────────────────────────────────────────
  function onDoorDown(e) {
    const h = e.target.closest('.bwh');
    if (h) { e.stopPropagation(); startDrag(e, h); return; }
    if (e.target.closest('.bdoor')) e.stopPropagation();   // a door tap isn't a pan or a ping (web/board.js listens on #bstage)
  }
  async function onDoorClick(e) {
    const b = e.target.closest('.bdoor'); if (!b || st.busy) return;
    const m = st.maps.find(x => x.id === b.dataset.map), w = m && m.walls.find(x => x.i === b.dataset.id); if (!w) return;
    if (st.open && isDm() && st.tool === 'edit') { st.sel = { map: m.id, i: w.i }; draw(); paint(); return; }
    const s = w.s || 'c';
    if (s === 'l' && !isDm()) { st.ctx.toast('{{plain:server.board.doorLocked}}', 'bad'); return; }
    if (!S().live) { st.ctx.toast('{{plain:board.msg.notSent}}', 'bad'); return; }
    st.busy = true;
    try { const r = await send('door', { map: m.id, id: w.i, s: s === 'o' ? 'c' : 'o' }); if (r && Array.isArray(r.walls)) { m.walls = r.walls; draw(); } }
    catch (err) { st.ctx.toast(errText(err), 'bad'); readMaps(); }
    st.busy = false;
  }

  // ── Taps on the map (the DM's tools) ─────────────────────────────────────────────────────────────────
  // Passive: web/board.js keeps one finger's pans and two fingers' pinches; a tap that didn't move is ours.
  const downs = new Map();
  function onDown(e) { downs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: Date.now(), n: downs.size + 1, target: e.target }); }
  function onUp(e) {
    const d = downs.get(e.pointerId); downs.delete(e.pointerId);
    if (!d || d.n > 1 || downs.size || st.drag) return;
    if (!st.open || !st.tool || !isDm()) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || Date.now() - d.t > 600) return;
    if (d.target && d.target.closest && d.target.closest('button, .bbar, .bwtools, .bpop, .bdtools, input, select')) return;
    tap(e.clientX, e.clientY);
  }
  function snapPoint(m, wx, wy) {
    const z = Math.max(0.05, B.view.get().z), near = 14 / z;
    let best = null, bd = near;
    for (const w of m.walls) for (const k of [0, 2]) { const [x, y] = toWorld(m, w.a[k], w.a[k + 1]), d = Math.hypot(x - wx, y - wy); if (d < bd) { bd = d; best = [x, y]; } }
    if (st.chain) for (const p of st.chain.pts) { const [x, y] = toWorld(m, p[0], p[1]), d = Math.hypot(x - wx, y - wy); if (d < bd) { bd = d; best = [x, y]; } }
    if (best) return best;
    const g = S().grid, sq = g.sq || 100, cx = g.ox + Math.round((wx - g.ox) / sq) * sq, cy = g.oy + Math.round((wy - g.oy) / sq) * sq;
    return Math.hypot(cx - wx, cy - wy) < Math.max(sq * 0.2, near) ? [cx, cy] : [wx, wy];
  }
  function tap(sx, sy) {
    const w = B.geom.toWorld(sx, sy);
    if (st.tool === 'edit') { pick(w.x, w.y); return; }
    const m = st.chain ? st.maps.find(x => x.id === st.chain.map) : mapAt(w.x, w.y);
    if (!m) { st.ctx.toast('{{plain:board.walls.onMap}}'); return; }   // a hint, not an error: the plain toast (#538 job 4)
    if (st.tool === 'light') { const p = toMap(m, w.x, w.y); edit(m, { lights: { add: [{ i: id4(), x: p[0], y: p[1], b: 6, d: 12 }] } }, r => { const l = r.lights[r.lights.length - 1]; st.sel = l ? { map: m.id, l: l.i } : null; }); return; }
    const [x, y] = snapPoint(m, w.x, w.y), p = toMap(m, x, y), now = Date.now();
    const dbl = st.lastTap && now - st.lastTap.t < 350 && Math.hypot(sx - st.lastTap.x, sy - st.lastTap.y) < 20;
    st.lastTap = { t: now, x: sx, y: sy };
    if (dbl && st.chain) { finish(); return; }
    const k = st.tool === 'door' ? 'd' : st.tool === 'window' ? 'n' : 'w';
    if (!st.chain) { st.chain = { map: m.id, k, pts: [p] }; draw(); paint(); return; }
    const last = st.chain.pts[st.chain.pts.length - 1];
    if (last[0] === p[0] && last[1] === p[1]) return;
    st.chain.pts.push(p);
    if (k !== 'w' || st.chain.pts.length > 60) finish(); else { draw(); paint(); }
  }
  function finish() {
    const c = st.chain; st.chain = null;
    if (!c || c.pts.length < 2) { draw(); paint(); return; }
    const m = st.maps.find(x => x.id === c.map); if (!m) { draw(); paint(); return; }
    const add = [];
    for (let j = 1; j < c.pts.length; j++) add.push(Object.assign({ i: id4(), a: c.pts[j - 1].concat(c.pts[j]), k: c.k }, c.k === 'd' ? { s: 'c' } : {}));
    edit(m, { walls: { add } });
  }
  async function edit(m, body, then) {
    if (!S().live) { st.ctx.toast('{{plain:board.msg.notSent}}', 'bad'); return; }
    try {
      const r = await send('walls', Object.assign({ map: m.id }, body));
      if (r) { m.walls = r.walls || m.walls; m.lights = r.lights || m.lights; if (then) then(r); }
    } catch (err) { st.ctx.toast(errText(err), 'bad'); readMaps(); }
    draw(); paint();
  }
  // Edit: the nearest line within reach of the tap, or a light
  function pick(wx, wy) { st.sel = nearest(wx, wy); draw(); paint(); }
  // the line or light nearest a world point, within a finger's reach: {map, i} or {map, l}, else null
  function nearest(wx, wy) {
    const z = Math.max(0.05, B.view.get().z), reach = 16 / z;
    let best = null, bd = reach;
    for (const m of shown()) {
      for (const l of m.lights) { const [x, y] = toWorld(m, l.x, l.y), d = Math.hypot(x - wx, y - wy); if (d < bd + 6 / z) { bd = d; best = { map: m.id, l: l.i }; } }
      for (const w of m.walls) {
        const [x1, y1] = toWorld(m, w.a[0], w.a[1]), [x2, y2] = toWorld(m, w.a[2], w.a[3]), dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
        let t = L2 ? ((wx - x1) * dx + (wy - y1) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(x1 + t * dx - wx, y1 + t * dy - wy); if (d < bd) { bd = d; best = { map: m.id, i: w.i }; }
      }
    }
    return best;
  }
  // the right-click and long-press menu (#538 job 2): a door's states (players: open or close an unlocked one), and the
  // DM's Remove for a wall, door, window or light (wall edits are in the shared Undo)
  function menu(h) {
    const at = nearest(h.w.x, h.w.y), m = at && st.maps.find(x => x.id === at.map); if (!m || !S().live) return null;
    const it = at.i ? m.walls.find(x => x.i === at.i) : m.lights.find(x => x.i === at.l); if (!it) return null;
    const dm = isDm(), door = at.i && it.k === 'd', s = it.s || 'c', items = [];
    if (!dm && (!door || s === 'l')) return null;   // (players: no locked door; the server sends them no door under fog, #770)
    if (door) for (const [v, t] of [['o', '{{plain:board.menu.open}}'], ['c', '{{plain:board.menu.close2}}'], ['l', '{{plain:board.menu.lock}}']]) if (v !== s && (dm || v !== 'l')) items.push({ t, run: () => doorTo(m, it, v) });
    const title = nameOf(at, it);
    if (dm) items.push({ t: '{{plain:board.menu.remove}}', run: () => { if (st.sel && st.sel.map === m.id && (st.sel.i === at.i || st.sel.l === at.l)) st.sel = null;
      removeOne(m, at); } });
    // Edit map (#538 job 3): the Walls tools, Edit, this one picked
    const editIt = () => { const btn = $('#bwallbtn'); if (btn && btn.getAttribute('aria-pressed') !== 'true') btn.click(); st.tool = 'edit'; st.chain = null; st.sel = at; draw(); paint(); };
    return { title, items, edit: dm ? editIt : null };
  }
  function findSel() {
    const m = st.sel && st.maps.find(x => x.id === st.sel.map); if (!m) return null;
    return st.sel.i ? m.walls.find(x => x.i === st.sel.i) : m.lights.find(x => x.i === st.sel.l);
  }
  // dragging a picked line's end or a light (its handle takes the finger: web/board.js never sees it)
  function startDrag(e, h) {
    const m = st.maps.find(x => x.id === st.sel.map), it = findSel(); if (!m || !it) return;
    try { h.setPointerCapture(e.pointerId); } catch (_) { /* not essential */ }
    st.drag = { m, it: JSON.parse(JSON.stringify(it)), end: h.dataset.end, h, id: e.pointerId, moved: false };
    const mv = ev => {
      if (!st.drag || ev.pointerId !== st.drag.id) return;
      const w = B.geom.toWorld(ev.clientX, ev.clientY), [x, y] = st.drag.end === 'l' ? [w.x, w.y] : snapPoint(m, w.x, w.y), p = toMap(m, x, y);
      if (st.drag.end === 'l') { st.drag.it.x = p[0]; st.drag.it.y = p[1]; } else { st.drag.it.a[+st.drag.end * 2] = p[0]; st.drag.it.a[+st.drag.end * 2 + 1] = p[1]; }
      st.drag.moved = true;
      const cur = st.drag.end === 'l' ? m.lights : m.walls, i = cur.findIndex(x => x.i === st.drag.it.i); if (i >= 0) cur[i] = st.drag.it;   // drawn where the finger is
      draw();
    };
    const up = ev => {
      if (!st.drag || ev.pointerId !== st.drag.id) return;
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      const d = st.drag; st.drag = null;
      if (!d.moved || ev.type === 'pointercancel') { readMaps(); return; }
      edit(m, d.end === 'l' ? { lights: { set: [d.it] } } : { walls: { set: [d.it] } });
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  // ── The bar buttons and the tools row ────────────────────────────────────────────────────────────────
  const TOOLS = [['wall', '🧱', '{{board.walls.wall}}'], ['door', '🚪', '{{board.walls.door}}'], ['window', '🪟', '{{board.walls.window}}'], ['light', '💡', '{{board.walls.light}}'], ['edit', '✋', '{{board.walls.edit}}']];
  const HINT = { wall: '{{board.walls.hintWall}}', door: '{{board.walls.hintDoor}}', window: '{{board.walls.hintDoor}}', light: '{{board.walls.hintLight}}', edit: '{{board.walls.hintEdit}}' };
  function myTokens() { const s = S(); return s.tokens.filter(t => t.k === 'c' && (s.mineChars || []).includes(t.id)); }
  function mount2() {
    const bar = $('#bbar'); if (!bar) return false;
    if (!$('#bwallbtn')) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'bb'; btn.id = 'bwallbtn'; btn.dataset.wact = 'walls'; btn.setAttribute('aria-pressed', 'false'); btn.setAttribute('aria-controls', 'bwtools'); btn.hidden = true;
      btn.innerHTML = '<span aria-hidden="true">🧱</span><span class="blab">{{board.walls.button}}</span>';
      bar.appendChild(btn);
      const lb = document.createElement('button');
      lb.type = 'button'; lb.className = 'bb'; lb.id = 'blightbtn'; lb.dataset.wact = 'mylight'; lb.setAttribute('aria-pressed', 'false'); lb.setAttribute('aria-controls', 'bwtools'); lb.hidden = true;
      lb.innerHTML = '<span aria-hidden="true">🔥</span><span class="blab">{{board.walls.myLight}}</span>';
      bar.appendChild(lb);
      const row = document.createElement('div'); row.id = 'bwtools'; row.className = 'bdtools bwtools'; row.setAttribute('role', 'toolbar'); row.setAttribute('aria-label', '{{attr:board.walls.label}}'); row.dataset.title = '{{attr:board.walls.button}}'; row.hidden = true;
      ($('#board') || document.body).appendChild(row);
      document.addEventListener('click', onClick);
      document.addEventListener('change', onChange);
      document.addEventListener('keydown', onKey);
    }
    return true;
  }
  function close() { st.open = false; st.panel = ''; st.tool = ''; st.chain = null; st.sel = null; draw(); paint(); }
  function onKey(e) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
    if (e.key === 'Escape' && st.chain) { e.stopImmediatePropagation(); finish(); return; }
    if (e.key === 'Escape' && st.open) { close(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && st.open && st.sel) { e.preventDefault(); removeSel(); }
  }
  const nameOf = (at, it) => at.l ? '{{plain:board.walls.light}}' : it.k === 'd' ? '{{plain:board.walls.door}}' : it.k === 'n' ? '{{plain:board.walls.window}}' : '{{plain:board.walls.wall}}';
  // the toast's Undo lays the same line or light again, with its own id, on the map as it is then
  function removeOne(m, at) {
    const k = at.i ? 'walls' : 'lights', it = m[k].find(x => x.i === (at.i || at.l)); if (!it) return;
    edit(m, { [k]: { rm: [it.i] } }, () => B.menu.gone(nameOf(at, it), () => { const now = st.maps.find(x => x.id === m.id); if (now && !now[k].some(x => x.i === it.i)) edit(now, { [k]: { add: [it] } }); }));
  }
  function removeSel() {
    const m = st.sel && st.maps.find(x => x.id === st.sel.map); if (!m) return;
    const at = st.sel; st.sel = null; removeOne(m, at);
  }
  const chip = (act, val, lab, on, extra) => '<button type="button" class="bb" data-wact="' + act + '" data-v="' + val + '" aria-pressed="' + !!on + '"' + (extra || '') + '>' + lab + '</button>';
  const lightOptions = cur => '<option value="">{{board.walls.off}}</option>' + PRESETS.map(([b, d, n]) => '<option value="' + b + '/' + d + '"' + (cur && cur.b === b && cur.d === d ? ' selected' : '') + '>' + n + ', ' + radiusText(b, d) + '</option>').join('')
    + (cur && !PRESETS.some(p => p[0] === cur.b && p[1] === cur.d) ? '<option value="' + cur.b + '/' + cur.d + '" selected>' + radiusText(cur.b, cur.d) + '</option>' : '');
  function paintButtons() {
    const btn = $('#bwallbtn'), lb = $('#blightbtn'); if (!btn) return { dm: false, mine: [] };
    const s = S(), dm = s.isDm && !guest(), mine = !dm && !guest() ? myTokens() : [];
    btn.hidden = !dm; lb.hidden = !mine.length;
    btn.setAttribute('aria-pressed', String(st.panel === 'walls')); lb.setAttribute('aria-pressed', String(st.panel === 'mine'));
    return { dm, mine };
  }
  const head = (title, help, before) => window.BoardHelp.head(title, 'data-wact="done"', { help, before: before || '' });
  function paint() {
    const row = $('#bwtools'); if (!row || !$('#bwallbtn')) return;
    const s = S(), { dm, mine } = paintButtons();
    if ((!dm && (st.panel === 'walls' || st.panel === 'tokens')) || (!mine.length && st.panel === 'mine')) { st.open = false; st.panel = ''; st.tool = ''; st.chain = null; st.sel = null; }
    row.hidden = !st.open;
    document.body.classList.toggle('walling', st.open && dm && !!st.tool);
    if (!st.open) return;
    if (st.panel === 'mine') {
      row.innerHTML = head('{{board.walls.myLight}}', true) + '<div class="bdrow bwlist">' + mine.map(t => '<label class="bwtl"><span>' + esc(t.name || '?') + '</span><select data-wtl="' + t.id + '">' + lightOptions(st.tl[t.id]) + '</select></label>').join('')
        + '</div><p class="bdhint small">{{board.walls.hintMine}}</p>';
      return;
    }
    if (st.panel === 'tokens') {
      const list = s.tokens.filter(t => t.k !== 'f' || t.readable !== false);
      row.innerHTML = head('{{board.walls.tokenLights}}', false, '<button type="button" class="iconbtn" data-wact="panel" data-v="walls" aria-label="{{attr:board.walls.back}}" title="{{attr:board.walls.back}}"><span aria-hidden="true">←</span></button>') + '<div class="bdrow bwlist">' + (list.length ? list.map(t => '<label class="bwtl"><span>' + esc(t.name || '?') + '</span><select data-wtl="' + t.id + '">' + lightOptions(st.tl[t.id]) + '</select></label>').join('') : '<span class="small">{{board.walls.noTokens}}</span>')
        + '</div>';
      return;
    }
    let sel = '';
    const it = findSel();
    if (st.tool === 'edit' && it && st.sel.i) {
      sel = '<div class="bdrow bwsel">' + chip('kind', 'w', '{{board.walls.wall}}', it.k === 'w') + chip('kind', 'd', '{{board.walls.door}}', it.k === 'd') + chip('kind', 'n', '{{board.walls.window}}', it.k === 'n')
        + (it.k === 'd' ? '<span class="bdsep"></span>' + chip('state', 'c', '{{board.walls.closed}}', (it.s || 'c') === 'c') + chip('state', 'o', '{{board.walls.open}}', it.s === 'o') + chip('state', 'l', '🔒 {{board.walls.locked}}', it.s === 'l') : '')
        + '<span class="bdsep"></span>' + chip('del', '', '{{board.walls.delete}}', false) + '</div>';
    } else if (st.tool === 'edit' && it && st.sel.l) {
      sel = '<div class="bdrow bwsel"><label class="bwtl"><span>{{board.walls.reach}}</span><select data-wll="' + it.i + '">' + lightOptions(it).replace('<option value="">{{board.walls.off}}</option>', '') + '</select></label>'
        + '<span class="bdsep"></span>' + chip('del', '', '{{board.walls.delete}}', false) + '</div>';
    }
    row.innerHTML = head('{{board.walls.button}}', true) + '<div class="bdrow">' + TOOLS.map(([k, ic, lab]) => '<button type="button" class="bb" data-wact="tool" data-v="' + k + '" aria-pressed="' + (st.tool === k) + '"><span aria-hidden="true">' + ic + '</span><span class="blab">' + lab + '</span></button>').join('')
      + '<span class="bdsep"></span><button type="button" class="bb" data-wact="panel" data-v="tokens"><span aria-hidden="true">🔥</span><span class="blab">{{board.walls.tokenLights}}</span></button>'
      + (st.chain ? '<button type="button" class="bb" data-wact="finish"><span class="blab">{{board.walls.finish}}</span></button>' : '')
      + '</div>' + sel
      + '<p class="bdhint small' + (st.tool === 'wall' ? ' bstat' : '') + '">' + (st.tool ? HINT[st.tool] : '{{board.walls.hintPick}}') + '</p>';
    const picked = row.querySelector('.bwsel'); if (picked) picked.scrollIntoView({ block: 'end' });   // a phone's panel is low: the state and Delete, not the tools
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function onClick(e) {
    const b = e.target.closest('[data-wact]'); if (!b || b.disabled) return;
    const a = b.dataset.wact, v = b.dataset.v;
    if ((a === 'walls' || a === 'mylight') && !st.open) { const d = $('#bdtools'), x = d && !d.hidden && d.querySelector('[data-dact="done"]'); if (x) x.click(); }
    if (a === 'walls') { if (st.panel === 'walls') close(); else { st.open = true; st.panel = 'walls'; st.tool = st.tool || 'wall'; draw(); paint(); } return; }
    if (a === 'mylight') { if (st.panel === 'mine') close(); else { st.open = true; st.panel = 'mine'; st.tool = ''; paint(); } return; }
    if (a === 'done') { if (st.chain) finish(); close(); return; }
    if (a === 'panel') { st.panel = v; st.chain = null; paint(); return; }
    if (a === 'finish') { finish(); return; }
    if (a === 'tool') { if (st.chain) finish(); st.tool = st.tool === v ? '' : v; st.sel = null; draw(); paint(); return; }
    const m = st.sel && st.maps.find(x => x.id === st.sel.map), it = findSel(); if (!m || !it) return;
    if (a === 'del') { removeSel(); return; }
    if (a === 'kind' && it.k !== v) { const n = { i: it.i, a: it.a, k: v }; if (v === 'd') n.s = 'c'; edit(m, { walls: { set: [n] } }); return; }
    if (a === 'state' && (it.s || 'c') !== v) { doorTo(m, it, v); }
  }
  async function doorTo(m, it, v) {
    try { const r = await send('door', { map: m.id, id: it.i, s: v }); if (r && Array.isArray(r.walls)) m.walls = r.walls; }
    catch (err) { st.ctx.toast(errText(err), 'bad'); }
    draw(); paint();
  }
  async function onChange(e) {
    const t = e.target;
    if (t && t.dataset && t.dataset.wtl) {
      const [b, d] = String(t.value || '').split('/').map(Number);
      try { await send('tlight', { id: t.dataset.wtl, l: t.value ? { b, d } : null }); st.ctx.toast(t.value ? '{{plain:board.walls.lit}}' : '{{plain:board.walls.out}}'); }
      catch (err) { st.ctx.toast(errText(err), 'bad'); }
      draw(); paint(); return;
    }
    if (t && t.dataset && t.dataset.wll) {
      const m = st.sel && st.maps.find(x => x.id === st.sel.map), it = findSel(); if (!m || !it) return;
      const [b, d] = String(t.value || '').split('/').map(Number);
      edit(m, { lights: { set: [{ i: it.i, x: it.x, y: it.y, b, d }] } });
    }
  }

  // ── Universal VTT map files (#482; the server's side: server/board_vtt.go) ─────────────────────────────
  // A .dd2vtt, .uvtt or .df2vtt dropped on the board or picked in Maps: opened here, its picture shrunk to what a map
  // upload takes (4096 px a side, 8 megapixels; WebP, else JPEG) so a 40 MB export still goes in, and sent to the map
  // upload with the file's walls, doors, lights and grid (the "vtt" part, before the picture). The board's grid then
  // follows the file's (the first map), or the new map is scaled to the board's squares (another map is there).
  const VTT = /\.(?:dd2vtt|uvtt|df2vtt)$/i, VTT_MAX = 25 * 1024 * 1024, DATA_MAX = 2 * 1024 * 1024, BODY_MAX = 10 * 1024 * 1024;
  const isVtt = f => !!f && VTT.test(f.name || '');
  function b64bytes(s) {   // base64 → bytes, in slices (a 40 MB string at once can fail on a phone)
    const clean = s.replace(/^data:[^,]*,/, '').replace(/\s+/g, ''), out = new Uint8Array(Math.floor(clean.length * 3 / 4));
    let n = 0;
    for (let i = 0; i < clean.length; i += 4 * 65536) { const bin = atob(clean.slice(i, i + 4 * 65536)); for (let j = 0; j < bin.length; j++) out[n++] = bin.charCodeAt(j); }
    return out.subarray(0, n);
  }
  async function importVtt(file) {
    if (!isDm()) return;
    if (st.busy) { st.ctx.toast('{{plain:board.walls.vttBusy}}'); return; }
    if (file.size > VTT_MAX) { st.ctx.toast('{{plain:board.walls.vttTooBig}}', 'bad'); return; }
    st.busy = true; const t = st.ctx.toast('{{plain:board.walls.vttReading}}', 'stay');   // one toast, changed in place as it goes (#538 job 4)
    try {
      let j; try { j = JSON.parse(await file.text()); } catch (_) { j = null; }
      if (!j || typeof j !== 'object' || typeof j.image !== 'string' || !j.resolution) { st.ctx.toast('{{plain:board.walls.vttBad}}', 'bad', t); return; }
      const data = JSON.stringify({ format: j.format, resolution: j.resolution, line_of_sight: j.line_of_sight || [], objects_line_of_sight: j.objects_line_of_sight || [], portals: j.portals || [], lights: j.lights || [] });
      if (new Blob([data]).size > DATA_MAX) { st.ctx.toast('{{plain:board.walls.vttTooMuch}}', 'bad', t); return; }   // the server's limit on what comes besides the picture (board_vtt.go vttMaxBytes)
      let bytes; try { bytes = b64bytes(j.image); } catch (_) { st.ctx.toast('{{plain:board.walls.vttBad}}', 'bad', t); return; }
      j = null;
      const room = BODY_MAX - 32 * 1024 - data.length;
      const pic = await st.ctx.shrink(new File([bytes], 'map'), room, true);   // always redrawn: the file's picture can be any format (web/board.js shrinkPic)
      bytes = null;
      if (!pic) { st.ctx.toast('{{plain:board.walls.vttDevice}}', 'bad', t); return; }   // a picture this device can't open (too big for a phone), or none
      if (pic.size > room) { st.ctx.toast('{{plain:board.walls.vttTooBig}}', 'bad', t); return; }
      const fd = new FormData(); fd.append('vtt', data); fd.append('file', pic);
      st.ctx.toast('{{plain:board.maps.uploading}}', 'stay', t);
      const r = await window.onceSend(st.ctx.pb, '/api/board/map/' + st.ctx.tid, fd);
      // the grid: the file's squares, or the map scaled to the board's (a map is already there)
      const v = r.vtt || {}, ppg = +v.sq || 0, others = st.maps.filter(m => m.id !== r.id).length;
      if (ppg > 0) {
        const body = {};
        if (!others && ppg >= 20 && ppg <= 400) { const sq = Math.round(ppg); body.grid = { sq, ox: 0, oy: 0, show: S().grid.show !== false }; body.maps = [{ id: r.id, scale: sq / ppg }]; }
        else body.maps = [{ id: r.id, scale: Math.min(20, Math.max(0.05, (S().grid.sq || 100) / ppg)) }];
        try { await send('layout', body); } catch (_) { /* the map is in; the DM sets the grid by hand */ }
      }
      try { await send('layout', {}); } catch (_) { /* touches the board, so every board reads the maps again */ }
      await readMaps();
      const msg = '{{plain:board.walls.vttDone walls=' + Math.max(0, (+v.walls || 0) - (+v.doors || 0)) + ' doors=' + (+v.doors || 0) + ' lights=' + (+v.lights || 0) + '}}';
      const kept = (+v.of > +v.walls ? ' {{plain:board.walls.vttKept n=' + (+v.walls || 0) + ' of=' + (+v.of || 0) + '}}' : '')
        + (+v.lightsOf > +v.lights ? ' {{plain:board.walls.vttLightsKept n=' + (+v.lights || 0) + ' of=' + (+v.lightsOf || 0) + '}}' : '');   // lights past 40 or off the picture (#776)
      st.ctx.toast(msg + kept, '', t);
    } catch (e) { st.ctx.toast(e && e.unsure ? '{{plain:common.once.unsure}}' : e && e.status && e.response && e.response.message || '{{plain:board.msg.notSent}}', 'bad', t); }
    finally { st.busy = false; }
  }
  // before web/board.js's own picker and drop (capture): a map file is ours, a picture stays theirs
  function vttHooks() {
    const f = $('#bfile'); if (f && !/dd2vtt/.test(f.accept || '')) f.accept = (f.accept ? f.accept + ',' : '') + '.dd2vtt,.uvtt,.df2vtt';
    document.addEventListener('change', e => { if (e.target && e.target.id === 'bfile' && isVtt(e.target.files && e.target.files[0])) { e.stopImmediatePropagation(); importVtt(e.target.files[0]); } }, true);
    document.addEventListener('drop', e => { const x = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (isVtt(x) && isDm() && e.target && e.target.closest && e.target.closest('#bstage')) { e.preventDefault(); e.stopImmediatePropagation(); importVtt(x); } }, true);
  }

  // The toast for an Undo or Redo of a wall entry (web/board.js stepText asks)
  function stepText(dir, e, who) {
    const w = who || '?';
    if (!e || !e.d) return dir === 'undo' ? '{{plain:board.walls.editUndone who=' + w + '}}' : '{{plain:board.walls.editRedone who=' + w + '}}';
    return (dir === 'undo' ? e.o : e.t) === 'o' ? '{{plain:board.walls.doorOpenedBy who=' + w + '}}' : '{{plain:board.walls.doorClosedBy who=' + w + '}}';
  }

  // ── Start ────────────────────────────────────────────────────────────────────────────────────────────
  async function mount(ctx) {
    if (st.ctx || !ctx || !ctx.pb) return;
    st.ctx = ctx;
    mount2();
    B.fx.on('board', takeBoard); B.fx.on('maps', takeMaps);
    vttHooks();
    if (B.menu) B.menu.add(menu);   // the right-click and long-press menu (#538 job 2)
    const stage = $('#bstage');
    if (stage) { stage.addEventListener('pointerdown', onDown, true); addEventListener('pointerup', onUp, true); addEventListener('pointercancel', e => downs.delete(e.pointerId), true); }
    B.view.on(zoomVars);
    // every board redraw (a move, an HP change): the bar's buttons; the walls only when who's looking or the grid changed
    let key = '';
    B.fx.on('draw', () => {
      const s = S(), k = String(s.isDm) + JSON.stringify(s.grid); if (k !== key) { key = k; draw(); }
      const row = $('#bwtools'); if (row && !row.hidden && row.contains(document.activeElement)) paintButtons(); else paint();
    });
    // one tools row at a time: the marks' row (web/board-draw.js) and this one sit in the same place
    const db = $('#bdrawbtn'); if (db) db.addEventListener('click', () => { if (st.open) close(); }, true);
    takeBoard(); takeMaps();   // what board.js has read so far
  }
  window.BoardWalls = Object.freeze({ mount, stepText });
})();
