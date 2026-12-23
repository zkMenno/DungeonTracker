// Web app: the map board's marks (map mode gap 2, #343; spec: the project doc claude/map-mode-parity.md, "The four
// gaps"): a ruler, pings and drawn lines. Decided (Menno, 24 Nov 21:10): everyone seated draws, lines fade after about a
// minute, the DM clears them all or locks drawing; anyone clears their own early with Clear mine (#407, Menno 26 Nov).
// What it does:
//   • ✏️ Marks in the bottom bar opens a row of tools: Ruler, Ping, Draw, Arrow (and for the DM: Clear drawings, Lock
//     drawing). A picked tool gets one finger or the mouse; two fingers still pinch and pan (web/board.js routes them).
//   • Ruler: drag from a token (its centre) or any square; both ends snap to square centres and it reads the account's
//     units, "30 ft (6 squares)" or "9 m (6 squares)" (#980; 5 ft or 1.5 m a square, a diagonal step counts one square
//     as in the 2024 rules). Only on this screen.
//     Between tokens at different heights (#479) the larger of the squares across and the squares up or down
//     counts, "30 ft (6 squares, 15 ft up)".
//     On a hex map it counts hexes, "30 ft (6 hexes)", heights too (#493); with no grid it reads the straight
//     line (#480), through the air between different heights (#493).
//   • Ping: a tap with the Ping tool, or a finger (or the mouse) held still on the empty map without a tool, shows a
//     pulse on every board of the table and the tablet in the pinger's colour, for about 2 s.
//   • Draw and Arrow: a free line or a straight arrow in the drawer's colour (their token's ring; the DM's red), on every
//     board within a second; it fades over its last 15 s and is gone after a minute.
// Nothing is stored: the route and the topic are live only (server/board_live.go, POST /api/board/live and
// dt/draw/<table>); a board opening or reconnecting reads the lines still fading (GET /api/board/live/<table>).
// Speed (#265's frame-rate bar): marks live in world space inside #bworld, so panning and zooming moves them with the
// map's own transform and never redraws them; only the ruler's readout follows the view while a ruler shows. Each
// line is its own small SVG whose fade is an opacity animation. transform and opacity only.
// Motion (DESIGN.md): the ping is a rare, two-beat pulse (no loop); reduced motion keeps a plain 2 s fade. Opening the
// tools row and picking a tool doesn't animate (seen often).
// Globals: none (one closure). Needs window.BOARD with pointer and draw (web/board.js); without them it does nothing.
(() => {
  'use strict';
  // The ruler's readout from a to b (world px, each with h: its height in metres, #479). g: the grid, GR: BOARD_GRID,
  // sq: a square's side in px. Squares: both ends at square centres, a diagonal step is one square (2024 rules); with
  // heights the larger of the steps across and the 1.5 m steps up or down counts. Hexes (#480) the same, in hexes
  // (#493). No grid: the straight line, the height in it too (#493). → {n: steps, text}.
  // dist: metres → text in the account's units (BOARD.dist, #980).
  // Pure and above the page's guard, so tools/test/board-ruler.js runs it in node.
  function rulerText(g, GR, sq, a, b, dist) {
    const k = GR.type(g), u = p => ({ x: (p.x - g.ox) / g.sq, y: (p.y - g.oy) / g.sq }), one = dist(1.5);
    const dh = (Number(b.h) || 0) - (Number(a.h) || 0), hm = dist(Math.abs(dh));   // (texts stay whole keys: tools/text.js)
    if (k === 'n') {   // no grid: straight through the air
      const m = dist(Math.hypot(GR.pointDist(u(a), u(b), g) * 1.5, dh));
      return { n: 0, text: dh > 0 ? '{{plain:board.draw.measureFreeUp m=' + m + ' h=' + hm + '}}' : dh < 0 ? '{{plain:board.draw.measureFreeDown m=' + m + ' h=' + hm + '}}' : '{{plain:board.draw.measureFree m=' + m + '}}' };
    }
    const flat = GR.hex(g) ? GR.pointDist(u(a), u(b), g) : Math.round(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / sq);
    const n = Math.max(flat, Math.round(Math.abs(dh) / 1.5)), m = dist(n * 1.5);
    if (GR.hex(g)) {
      if (dh && n === 1) return { n, text: dh > 0 ? '{{plain:board.draw.measureHexOneUp m=' + one + ' h=' + hm + '}}' : '{{plain:board.draw.measureHexOneDown m=' + one + ' h=' + hm + '}}' };
      if (dh) return { n, text: dh > 0 ? '{{plain:board.draw.measureHexUp m=' + m + ' n=' + n + ' h=' + hm + '}}' : '{{plain:board.draw.measureHexDown m=' + m + ' n=' + n + ' h=' + hm + '}}' };
      return { n, text: n === 1 ? '{{plain:board.draw.measureHexOne m=' + one + '}}' : '{{plain:board.draw.measureHex m=' + m + ' n=' + n + '}}' };
    }
    if (dh && n === 1) return { n, text: dh > 0 ? '{{plain:board.draw.measureOneUp m=' + one + ' h=' + hm + '}}' : '{{plain:board.draw.measureOneDown m=' + one + ' h=' + hm + '}}' };
    if (dh) return { n, text: dh > 0 ? '{{plain:board.draw.measureUp m=' + m + ' n=' + n + ' h=' + hm + '}}' : '{{plain:board.draw.measureDown m=' + m + ' n=' + n + ' h=' + hm + '}}' };
    if (n === 1) return { n, text: '{{plain:board.draw.measureOne m=' + one + '}}' };
    return { n, text: '{{plain:board.draw.measure m=' + m + ' n=' + n + '}}' };
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { rulerText }; return; }
  const B = window.BOARD; if (!B || !B.draw || !B.pointer) return;
  const $ = s => document.querySelector(s);
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)');
  const SVGNS = 'http://www.w3.org/2000/svg';
  const TTL = 60000, PING_MS = 2000, MAX_PTS = 256, MAX_LINES = 40, MAX_PINGS = 8;
  const st = { open: false, tool: '', locked: false, lines: new Map(), stroke: null, ruler: null, rulerOff: null, me: '' };

  const S = () => B.state();
  const sqPx = () => B.geom.sq;
  // a stroke's width in world px: a share of the square, and at least px on screen at today's zoom (a zoomed-out phone)
  const strokeW = (share, px) => Math.max(sqPx() * share, px / Math.max(0.05, B.view.get().z)).toFixed(1) + 'px';
  const errText = B.errText;   // the board's (#525)
  // my own mark's colour key, as the server works it out (server/board_live.go liveAccess)
  function myBy() {
    const s = S();
    if (B.draw.guest()) return 'tablet';
    if (s.isDm) return 'dm';
    return (s.mineChars || []).find(c => (s.seated || []).includes(c)) || 'tablet';
  }
  const mayDraw = () => { const s = S(); return s.live && (!st.locked || s.isDm); };

  // ── Layer ─────────────────────────────────────────────────────────────────────────────────────────────────
  function layer() {
    let l = $('#bdraw');
    if (!l) {
      const w = $('#bworld'); if (!w) return null;
      l = document.createElement('div'); l.id = 'bdraw'; l.className = 'bdraw'; l.setAttribute('aria-hidden', 'true');
      const top = $('#bfxtop'); if (top && top.parentNode === w) w.insertBefore(l, top); else w.appendChild(l);
    }
    return l;
  }
  const el = (n, a) => { const e = document.createElementNS(SVGNS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const pathOf = pts => { let d = 'M' + pts[0] + ' ' + pts[1]; for (let i = 2; i < pts.length; i += 2) d += 'L' + pts[i] + ' ' + pts[i + 1]; return d; };
  // an arrow: its shaft and a head at the end, sized from the grid square (so it scales with the map)
  function arrowHead(pts) {
    const n = pts.length, x1 = pts[n - 2], y1 = pts[n - 1], x0 = pts[0], y0 = pts[1];
    const a = Math.atan2(y1 - y0, x1 - x0), h = sqPx() * 0.45, w = 0.5;
    return 'M' + (x1 - h * Math.cos(a - w)) + ' ' + (y1 - h * Math.sin(a - w)) + 'L' + x1 + ' ' + y1 + 'L' + (x1 - h * Math.cos(a + w)) + ' ' + (y1 - h * Math.sin(a + w));
  }
  function lineSvg(l) {
    const svg = el('svg', { class: 'bdl', width: '1', height: '1', 'data-id': l.id || '', 'data-by': l.by || '' });
    svg.style.color = B.ring(l.by);
    svg.style.setProperty('--bdw', strokeW(0.09, 4));
    const pts = l.arrow ? [l.pts[0], l.pts[1], l.pts[l.pts.length - 2], l.pts[l.pts.length - 1]] : l.pts;
    // a wider white stroke under it so it reads on any map (no CSS filter: those cost frames while zooming, #265)
    for (const cls of ['bdhalo', 'bdmain']) {   // data-p: s the shaft, h an arrow's head
      svg.appendChild(el('path', { d: pathOf(pts), class: cls, 'data-p': 's' }));
      if (l.arrow) svg.appendChild(el('path', { d: arrowHead(pts), class: cls + ' bdhead', 'data-p': 'h' }));
    }
    return svg;
  }
  // a line from the server: drawn once (a second copy of an id is dropped), fading by its age
  function showLine(l, now) {
    if (!l || !Array.isArray(l.pts) || l.pts.length < 4 || (l.id && st.lines.has(l.id))) return;
    const L = layer(); if (!L) return;
    const age = Math.max(0, (now || Date.now()) - (+l.at || Date.now()));
    if (age >= TTL) return;
    const svg = lineSvg(l);
    svg.style.animationDuration = TTL + 'ms'; svg.style.animationDelay = (-age) + 'ms';
    L.appendChild(svg);
    const rec = { svg, pts: l.pts, t: setTimeout(() => dropLine(l.id), TTL - age) };
    st.lines.set(l.id, rec);
    while (st.lines.size > MAX_LINES) dropLine(st.lines.keys().next().value);
  }
  function dropLine(id) { const r = st.lines.get(id); if (!r) return; clearTimeout(r.t); r.svg.remove(); st.lines.delete(id); }
  function clearLines() { for (const id of [...st.lines.keys()]) dropLine(id); }
  // one drawer's lines (Clear mine, #407): by the colour key each line carries ("dm", "tablet" or a character id)
  function linesBy(by) { return [...st.lines.entries()].filter(([, r]) => r && r.svg && r.svg.dataset.by === by).map(([id]) => id); }
  function dropMine(by) { for (const id of linesBy(by)) dropLine(id); }
  function mineCount() { return linesBy(myBy()).length; }

  function showPing(p) {
    const L = layer(); if (!L || !Number.isFinite(+p.x) || !Number.isFinite(+p.y)) return;
    const d = document.createElement('div'); d.className = 'bdping' + (REDUCE.matches ? ' still' : '');
    d.style.color = B.ring(p.by);
    d.style.transform = 'translate(' + (+p.x) + 'px,' + (+p.y) + 'px) scale(' + (1 / Math.max(0.05, B.view.get().z)) + ')';
    d.innerHTML = '<i></i><i></i><b></b>';
    L.appendChild(d);
    // at most 8 pulses at once (#394): a burst from the whole table drops the oldest, so the page never piles them up
    const all = L.querySelectorAll('.bdping'); for (let i = 0; i < all.length - MAX_PINGS; i++) all[i].remove();
    setTimeout(() => d.remove(), PING_MS + 200);
    const sr = $('#bdsr'); if (sr) { sr.textContent = ''; sr.textContent = '{{plain:board.draw.pinged}}'; }
  }

  // ── Ruler (this screen only) ────────────────────────────────────────────────────────────────────────────
  // the middle of the cell under a point: a square's, a hex's (#480), or the point itself with no grid
  const GR = window.BOARD_GRID;
  const centreOfSq = (wx, wy) => { const g = S().grid, sq = g.sq, c = GR.cellMid({ x: (wx - g.ox) / sq, y: (wy - g.oy) / sq }, g); return { x: g.ox + c.x * sq, y: g.oy + c.y * sq }; };
  function tokenCentre(id) {
    const t = (S().tokens || []).find(x => x.id === id); if (!t) return null;
    const p = B.geom.sqToWorld(t.x, t.y), h = (t.sz || 1) * sqPx() / 2; return { x: p.x + h, y: p.y + h };
  }
  // the height (#479) of the token whose squares hold world point p, 0 on an empty square
  function heightAt(p) {
    const g = S().grid, sq = g.sq;
    for (const t of S().tokens || []) { const a = B.geom.sqToWorld(t.x, t.y), w = (t.sz || 1) * sq;
      if (p.x >= a.x && p.x < a.x + w && p.y >= a.y && p.y < a.y + w) return Number(t.h) || 0; }
    return 0;
  }
  const measure = (a, b) => rulerText(S().grid, GR, sqPx(), a, b, B.dist);
  function paintRuler() {
    const r = st.ruler, L = layer(); if (!r || !L) return;
    if (!r.svg) {
      r.svg = el('svg', { class: 'bdruler', width: '1', height: '1' }); r.svg.style.setProperty('--bdw', strokeW(0.06, 3));
      r.svg.append(el('path', { class: 'bdhalo' }), el('path', { class: 'bdrl' }), el('circle', { class: 'bdre', r: String(sqPx() * 0.12) }), el('circle', { class: 'bdre', r: String(sqPx() * 0.12) }));
      L.appendChild(r.svg);
      r.lab = document.createElement('div'); r.lab.className = 'bdrlab'; r.lab.setAttribute('role', 'status'); $('#board').appendChild(r.lab);
      st.rulerOff = B.view.on(placeLabel);
    }
    const [halo, line, c0, c1] = r.svg.children, d = 'M' + r.a.x + ' ' + r.a.y + 'L' + r.b.x + ' ' + r.b.y;
    halo.setAttribute('d', d); line.setAttribute('d', d);
    c0.setAttribute('cx', r.a.x); c0.setAttribute('cy', r.a.y); c1.setAttribute('cx', r.b.x); c1.setAttribute('cy', r.b.y);
    r.lab.textContent = measure(r.a, r.b).text;
    placeLabel();
  }
  function placeLabel() {
    const r = st.ruler; if (!r || !r.lab) return;
    const p = B.geom.toScreen(r.b.x, r.b.y), half = r.lab.offsetWidth / 2 + 8,   // whole on screen, 8 px off the edge ("20 ft (4 squares, 10 ft up)" ran off a phone, #980)
      x = Math.max(half, Math.min(document.documentElement.clientWidth - half, p.x)); r.lab.style.transform = 'translate(' + x + 'px,' + (p.y - 28) + 'px) translate(-50%,-100%)';   // (a turned map in minis mode, #478)
  }
  function endRuler() {
    const r = st.ruler; st.ruler = null; if (!r) return;
    clearTimeout(r.t); if (r.svg) r.svg.remove(); if (r.lab) r.lab.remove();
    if (st.rulerOff) { st.rulerOff(); st.rulerOff = null; }
  }

  // ── Sending ────────────────────────────────────────────────────────────────────────────────────────────
  async function ping(sx, sy) {
    if (!S().live) return;
    const w = B.geom.toWorld(sx, sy);
    const x = Math.round(w.x * 10) / 10, y = Math.round(w.y * 10) / 10;
    showPing({ x, y, by: myBy() });   // here at once; the server's copy of it is dropped (onLive)
    st.myPings.push({ x, y, t: Date.now() });
    try { await B.draw.send({ k: 'ping', x, y }); }
    catch (e) { st.myPings = st.myPings.filter(p => p.x !== x || p.y !== y); B.toast(errText(e), 'bad'); }
  }
  st.myPings = [];   // my own pings, shown already: their copy from the server isn't shown again
  function mineEcho(m) {
    const now = Date.now(); st.myPings = st.myPings.filter(p => now - p.t < 5000);
    const i = st.myPings.findIndex(p => p.x === +m.x && p.y === +m.y);
    if (i < 0 || m.by !== myBy()) return false;
    st.myPings.splice(i, 1); return true;
  }
  async function sendLine(pts, arrow) {
    const tmp = { id: 'tmp' + Math.random().toString(36).slice(2), by: myBy(), pts, arrow, at: Date.now() };
    showLine(tmp);
    try {
      const r = await B.draw.send({ k: 'line', pts, arrow: !!arrow });
      // the server's copy may already be here: keep one
      const rec = st.lines.get(tmp.id);
      if (rec && r && r.id) { if (st.lines.has(r.id)) dropLine(tmp.id); else { st.lines.delete(tmp.id); rec.svg.dataset.id = r.id; st.lines.set(r.id, rec); } }
    } catch (e) { dropLine(tmp.id); B.toast(errText(e), 'bad'); if (e && e.status === 403) { st.locked = true; paint(); } }
  }

  // ── The pointer seam (web/board.js routes one finger or the mouse here while a tool is picked) ───────────────
  B.pointer({
    active: () => !!st.tool,
    down(e, tokenId) {
      const w = B.geom.toWorld(e.clientX, e.clientY);
      if (st.tool === 'ruler') {
        endRuler();
        const a = (tokenId && tokenCentre(tokenId)) || centreOfSq(w.x, w.y); a.h = heightAt(a);
        st.ruler = { a, b: a }; paintRuler(); return true;
      }
      if (st.tool === 'ping') { st.stroke = { ping: true, sx: e.clientX, sy: e.clientY }; return true; }
      if (st.tool === 'line' || st.tool === 'arrow') {
        if (!mayDraw()) { B.toast(st.locked ? '{{plain:board.draw.lockedHint}}' : '{{plain:board.msg.notSent}}', 'bad'); return true; }
        const svg = lineSvg({ by: myBy(), pts: [w.x, w.y, w.x, w.y], arrow: st.tool === 'arrow' }); svg.classList.add('draft');
        const L = layer(); if (L) L.appendChild(svg);
        st.stroke = { pts: [Math.round(w.x * 10) / 10, Math.round(w.y * 10) / 10], arrow: st.tool === 'arrow', svg, lx: e.clientX, ly: e.clientY };
        return true;
      }
      return false;
    },
    move(e) {
      if (st.ruler && st.tool === 'ruler') { const w = B.geom.toWorld(e.clientX, e.clientY); st.ruler.b = centreOfSq(w.x, w.y); st.ruler.b.h = heightAt(st.ruler.b); paintRuler(); return; }
      const s = st.stroke; if (!s || s.ping) return;
      if (Math.hypot(e.clientX - s.lx, e.clientY - s.ly) < 4) return;
      s.lx = e.clientX; s.ly = e.clientY;
      const w = B.geom.toWorld(e.clientX, e.clientY), p = [Math.round(w.x * 10) / 10, Math.round(w.y * 10) / 10];
      if (s.arrow) s.pts = [s.pts[0], s.pts[1]].concat(p);
      else { s.pts.push(p[0], p[1]); if (s.pts.length > 2 * MAX_PTS) s.pts = s.pts.filter((_, i) => (i >> 1) % 2 === 0 || i >= s.pts.length - 2); }
      const pts = s.pts.length >= 4 ? s.pts : s.pts.concat(s.pts);
      const d = pathOf(s.arrow ? [pts[0], pts[1], pts[pts.length - 2], pts[pts.length - 1]] : pts), h = s.arrow ? arrowHead(pts) : '';
      for (const p of s.svg.children) p.setAttribute('d', p.dataset.p === 'h' ? h : d);
    },
    up(e) {
      if (st.ruler && st.tool === 'ruler') { const r = st.ruler; r.t = setTimeout(() => { if (st.ruler === r) endRuler(); }, 4000); return; }
      const s = st.stroke; st.stroke = null; if (!s) return;
      if (s.ping) { if (Math.hypot(e.clientX - s.sx, e.clientY - s.sy) < 8) ping(e.clientX, e.clientY); return; }
      s.svg.remove();
      if (s.pts.length < 4) return;
      const n = s.pts.length, far = Math.hypot(s.pts[n - 2] - s.pts[0], s.pts[n - 1] - s.pts[1]);
      if (s.arrow && far < sqPx() * 0.3) return;   // a tap with the arrow isn't an arrow
      sendLine(s.pts.slice(0, 2 * MAX_PTS), s.arrow);
    },
    cancel() { const s = st.stroke; st.stroke = null; if (s && s.svg) s.svg.remove(); if (st.tool === 'ruler') endRuler(); },
    hold: (sx, sy) => { if (navigator.vibrate) { try { navigator.vibrate(8); } catch (_) { /* no vibration: fine */ } } ping(sx, sy); },
  });

  // ── The tools row ──────────────────────────────────────────────────────────────────────────────────────
  const TOOLS = [['ruler', '📏', '{{board.draw.ruler}}'], ['ping', '📍', '{{board.draw.ping}}'], ['line', '✏️', '{{board.draw.line}}'], ['arrow', '➹', '{{board.draw.arrow}}']];
  const HINT = { ruler: '{{board.draw.hintRuler}}', ping: '{{board.draw.hintPing}}', line: '{{board.draw.hintLine}}', arrow: '{{board.draw.hintArrow}}' };
  function mount() {
    const bar = $('#bbar'); if (!bar || $('#bdrawbtn')) return !!bar;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'bb'; btn.id = 'bdrawbtn'; btn.dataset.dact = 'tools'; btn.setAttribute('aria-pressed', 'false'); btn.setAttribute('aria-controls', 'bdtools');
    btn.innerHTML = '<span aria-hidden="true">✏️</span><span class="blab">{{board.draw.button}}</span>';
    bar.appendChild(btn);
    const row = document.createElement('div'); row.id = 'bdtools'; row.className = 'bdtools'; row.setAttribute('role', 'toolbar'); row.setAttribute('aria-label', '{{attr:board.draw.label}}'); row.dataset.title = '{{attr:board.draw.button}}'; row.hidden = true;
    $('#board').appendChild(row);
    const sr = document.createElement('p'); sr.id = 'bdsr'; sr.className = 'bdsr'; sr.setAttribute('aria-live', 'polite'); $('#board').appendChild(sr);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !st.open || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
      setTool(''); st.open = false; paint();
    });
    return true;
  }
  function paint() {
    const row = $('#bdtools'), btn = $('#bdrawbtn'); if (!row || !btn) return;
    const s = S();
    btn.setAttribute('aria-pressed', String(st.open)); row.hidden = !st.open;
    document.body.classList.toggle('drawing', !!st.tool);
    if (!st.open) return;
    const locked = st.locked && !s.isDm;
    row.innerHTML = '<div class="bdrow">'
      + TOOLS.map(([k, ic, lab]) => '<button type="button" class="bb" data-dact="tool" data-tool="' + k + '" aria-pressed="' + (st.tool === k) + '"'
        + (locked && (k === 'line' || k === 'arrow') ? ' disabled' : '') + '><span aria-hidden="true">' + ic + '</span><span class="blab">' + lab + '</span></button>').join('')
      + '<span class="bdsep"></span><button type="button" class="bb" data-dact="mine"' + (mineCount() ? '' : ' disabled') + '><span aria-hidden="true">⌫</span><span class="blab">{{board.draw.clearMine}}</span></button>'
      + (s.isDm ? '<button type="button" class="bb" data-dact="clear"' + (st.lines.size ? '' : ' disabled') + '><span aria-hidden="true">🧽</span><span class="blab">{{board.draw.clear}}</span></button>'
        + '<button type="button" class="bb" data-dact="lock" aria-pressed="' + st.locked + '"><span aria-hidden="true">' + (st.locked ? '🔒' : '🔓') + '</span><span class="blab">' + (st.locked ? '{{board.draw.unlock}}' : '{{board.draw.lock}}') + '</span></button>' : '')
      + (window.BoardHelp ? window.BoardHelp.btn('bb') : '') + '<button type="button" class="bb bdx" data-dact="done" aria-label="{{attr:sheet.header.close}}"><span aria-hidden="true">✕</span></button></div>'
      + (locked ? '<p class="bdhint small bstat">{{board.draw.lockedHint}}</p>' : '<p class="bdhint small">' + (HINT[st.tool] || '{{board.draw.hintPing}}') + '</p>');
  }
  function setTool(k) {
    if (k !== 'ruler') endRuler();
    const s = st.stroke; st.stroke = null; if (s && s.svg) s.svg.remove();
    st.tool = k;
  }
  async function onClick(e) {
    const b = e.target.closest('[data-dact]'); if (!b || b.disabled) return;
    const a = b.dataset.dact;
    if (a === 'tools') { st.open = !st.open; if (!st.open) setTool(''); paint(); return; }
    if (a === 'done') { st.open = false; setTool(''); paint(); return; }
    if (a === 'tool') { setTool(st.tool === b.dataset.tool ? '' : b.dataset.tool); paint(); return; }
    if (a === 'mine') { b.disabled = true; await clearMine(); return; }
    if (a === 'clear' || a === 'lock') {
      b.disabled = true;
      try {
        if (a === 'clear') await clearAll(true);
        else { const on = !st.locked; await B.draw.send({ k: 'lock', on }); st.locked = on; B.toast(on ? '{{plain:board.draw.lockedOn}}' : '{{plain:board.draw.lockedOff}}'); }
      } catch (err) { B.toast(errText(err), 'bad'); }
      paint();
    }
  }

  // Clear mine (#407): your own lines, on every board; the server knows who you are
  async function clearMine() {
    try { await B.draw.send({ k: 'mine' }); dropMine(myBy()); B.toast('{{plain:board.draw.clearedMine}}'); }
    catch (err) { B.toast(errText(err), 'bad'); }
    paint();
  }
  async function clearAll(raise) {   // the DM's Clear drawings (raise: the caller shows the error)
    try { await B.draw.send({ k: 'clear' }); clearLines(); B.toast('{{plain:board.draw.cleared}}'); }
    catch (err) { if (raise) throw err; B.toast(errText(err), 'bad'); }
    paint();
  }
  // the right-click and long-press menu (#538 job 2): a line under the pointer. Lines aren't stored one by one (they
  // fade after a minute), so it offers what the tools row does: Clear mine, and the DM's Clear drawings.
  function menu(h) {
    if (!S().live || !st.lines.size) return null;
    const z = Math.max(0.05, B.view.get().z), reach = 12 / z, near = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / L2)) : 0; return Math.hypot(a[0] + t * dx - p.x, a[1] + t * dy - p.y) < reach; };
    const hit = [...st.lines.values()].reverse().find(r => { const q = r.pts || []; for (let i = 0; i + 3 < q.length; i += 2) if (near(h.w, [q[i], q[i + 1]], [q[i + 2], q[i + 3]])) return true; return false; });
    if (!hit) return null;
    const items = [];
    if (hit.svg.dataset.by === myBy()) items.push({ t: '{{plain:board.draw.clearMine}}', run: clearMine });
    if (S().isDm) items.push({ t: '{{plain:board.draw.clear}}', run: () => clearAll(false) });
    return items.length ? { title: '{{plain:board.menu.drawing}}', items } : null;
  }

  // ── Live ───────────────────────────────────────────────────────────────────────────────────────────────
  function onLive(m) {
    if (!m || typeof m !== 'object') return;
    if (m.k === 'ping') { if (!mineEcho(m)) showPing(m); return; }
    if (m.k === 'line' && m.line) { showLine(Object.assign({}, m.line, { at: Date.now() })); if (st.open) paint(); return; }   // live: it was just drawn
    if (m.k === 'clear') { clearLines(); if (st.open) paint(); return; }
    if (m.k === 'mine' && m.by) { dropMine(m.by); if (st.open) paint(); return; }
    if (m.k === 'lock') { st.locked = !!m.on; if (st.locked && !S().isDm && (st.tool === 'line' || st.tool === 'arrow')) setTool(''); paint(); }
  }
  async function readAll() {
    try {
      const r = await B.draw.read();
      st.locked = !!(r && r.locked);
      const keep = new Set((r && r.lines || []).map(l => l.id));
      for (const id of [...st.lines.keys()]) if (!keep.has(id) && !String(id).startsWith('tmp')) dropLine(id);
      // the server's clock decides a line's age, so a phone whose clock is off still fades it on time
      const skew = r && Number.isFinite(+r.now) ? Date.now() - +r.now : 0;
      for (const l of (r && r.lines) || []) showLine(l, Date.now() - skew);
      paint();
    } catch (_) { /* offline or not ready: the next reconnect reads again */ }
  }

  let started = false;
  function start() {
    if (started || !mount()) return;
    if (!S().table || !S().me) return;
    started = true;
    B.draw.on(onLive).catch(() => {});
    if (B.menu) B.menu.add(menu);
    readAll();
    B.fx.on('connect', readAll);
  }
  // the board builds its page first; it's there once the first state comes (BOARD.fx 'draw' on every board read)
  start();
  if (!started) { const off = B.fx.on('draw', () => { start(); if (started) off(); }); }
})();
