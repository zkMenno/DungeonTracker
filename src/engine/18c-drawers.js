// ── §18c Drawer helpers ─────────────────────────────────────────────────────────────────────────────
// What the drawers (☰ menu §18, Quick roll §18d, rests §18e, the HP drawer §12) and dialogs share, kept apart so each
// drawer's own file stays readable (#25, 12 Nov):
//   bindDragList()   drag to reorder a list (Quick roll's favourites, and §10's favourite lists too);
//   markScroll(), fitBox()   the "scroll for more" strips, and on phones a box sized to the screen;
//   SCROLL_TRAP      swipes and the mouse wheel on a drawer or dialog never scroll the page behind it;
//   CARD_RO         the card at the bottom (§21's sync card, web/sheet-boot.js's two): its height, so the focus stays clear of it;
//   autoCloseRoll()  confirmation sheets (rests, restore, healing) that close themselves after a few seconds.
// Uses: $ (§2); deskFine, closeRoll (§4); tabBarH (§15).
// ── Drag to reorder ────────────────────────────────────────────────────────────────────────────────────────
// Drag to reorder a list. Mouse: press and drag. Touch: hold ~0.35 s, then drag (a quick swipe still scrolls).
// root: an element that stays on the page (listeners are bound once per name); name: which list on that root;
// rowSel: the draggable rows inside it; keyOf(row) → its key; done(order, list) gets the new order of keys and the
// list element they're in. A drag never counts as a tap (the click after it is swallowed).
// opts.handle (the Gear tab's grip, #622): a press on it drags at once, mouse or finger (it has touch-action: none);
// elsewhere in a row only a finger's hold does, so a mouse there still selects text and presses buttons. opts.scroll:
// the page scrolls by itself while the row is held near the top or bottom of the screen (lists longer than a phone).
// opts.tall: tall cards swap sooner (the leading edge counts, not the middle).
// Past the first or last place the row slows with rising friction (rubber band, DESIGN.md §5); the pointer is
// captured once a drag starts, so it can't be lost to another element.
function bindDragList(root, name, rowSel, keyOf, done, opts){
  if (!root || (root._drags = root._drags || {})[name]) return; root._drags[name] = true;
  const o = opts || {};
  let d = null;
  // the visible sibling rows of a row
  const rowsNow = row => [...row.parentElement.children].filter(r => r.matches(rowSel) && !r.hidden);
  // the drag starts: measure the rows once (in page coordinates, so the page may scroll under it), lift the row
  const begin = () => {
    if (!d) return; d.armed = true; d.rows = rowsNow(d.row); d.i = d.rows.indexOf(d.row); d.to = d.i; d.sy = window.scrollY;
    d.tops = d.rows.map(r => r.getBoundingClientRect().top); d.hs = d.rows.map(r => r.getBoundingClientRect().height);
    d.row.classList.add('dragging'); root.classList.add('dragmode'); d.rows.forEach(r => { if (r !== d.row) r.style.transition = 'transform .15s ease'; });
    try { root.setPointerCapture(d.pid); } catch (_) { /* the pointer is already gone */ }
    if (d.touch && navigator.vibrate) try { navigator.vibrate(12); } catch(_){}
    if (o.scroll) d.raf = requestAnimationFrame(edge);
  };
  // past the ends: up to 40 px more, ever slower
  const band = x => Math.sign(x) * 40 * (1 - 1 / (Math.abs(x) / 80 + 1));
  // follow the pointer; rows between the old and new place shift by the dragged row's height (plus the gap)
  const move = y => {
    d.y = y; const dy = y - d.y0 + window.scrollY - d.sy, last = d.rows.length - 1;
    const lo = d.tops[0] - d.tops[d.i], hi = d.tops[last] + d.hs[last] - d.tops[d.i] - d.hs[d.i];
    d.row.style.transform = 'translateY('+(dy < lo ? lo + band(dy - lo) : dy > hi ? hi + band(dy - hi) : dy)+'px)';
    // (o.tall: rows taller than a finger's reach, the combo cards, swap once the leading edge passes half of the next one)
    const mid = d.tops[d.i] + (o.tall ? (dy > 0 ? d.hs[d.i] : 0) : d.hs[d.i]/2) + dy;
    const gap = d.rows.length > 1 ? (d.i + 1 < d.rows.length ? d.tops[d.i+1] - d.tops[d.i] - d.hs[d.i] : d.tops[d.i] - d.tops[d.i-1] - d.hs[d.i-1]) : 0;
    const h = d.hs[d.i] + Math.max(0, gap);
    d.to = d.rows.filter((r, j) => j !== d.i && d.tops[j] + d.hs[j]/2 < mid).length;
    d.rows.forEach((r, j) => { if (j === d.i) return;
      const shift = (d.i < d.to && j > d.i && j <= d.to) ? -h : (d.i > d.to && j >= d.to && j < d.i) ? h : 0;
      r.style.transform = shift ? 'translateY('+shift+'px)' : ''; });
  };
  // opts.scroll: held within 70 px of the top or of the tab bar, the page scrolls (faster nearer the edge)
  const edge = () => {
    if (!d || !d.armed) return;
    const top = 70 - d.y, bot = d.y - (window.innerHeight - (typeof tabBarH === 'function' ? tabBarH() : 0) - 70);
    const v = top > 0 ? -Math.min(14, top / 4) : bot > 0 ? Math.min(14, bot / 4) : 0;
    if (v) { const s0 = window.scrollY; window.scrollBy(0, v); if (window.scrollY !== s0) move(d.y); }
    d.raf = requestAnimationFrame(edge);
  };
  // drop: reset styles, swallow the next click, report the new order if it changed
  const finish = () => {
    if (!d) return; clearTimeout(d.timer); cancelAnimationFrame(d.raf); const was = d; d = null;
    if (!was.armed) return;
    root.classList.remove('dragmode');
    was.rows.forEach(r => { r.style.transform = r.style.transition = ''; }); was.row.classList.remove('dragging');
    const eat = e => { e.stopPropagation(); e.preventDefault(); }; window.addEventListener('click', eat, {capture:true, once:true}); setTimeout(() => window.removeEventListener('click', eat, {capture:true}), 300);
    if (was.to === was.i) return;
    const order = was.rows.map(keyOf), [m] = order.splice(was.i, 1); order.splice(was.to, 0, m);
    done(order, was.row.parentElement);
  };
  root.addEventListener('pointerdown', e => {
    const row = e.target.closest(rowSel); if (!row || !root.contains(row) || e.button > 0) return;
    if (e.target.closest('input,textarea,select') || (!o.summary && e.target.closest('summary'))) return;   // (o.summary: rows that are a <details>' summary, the Traits tab, #681)
    // (o.handle: a grip starts the drag at once; anywhere else the mouse drags after a few pixels and a finger after a hold)
    const grip = !!(o.handle && e.target.closest(o.handle)), touch = e.pointerType !== 'mouse';
    if (rowsNow(row).length < 2) return;
    d = {row, y0:e.clientY, x0:e.clientX, y:e.clientY, pid:e.pointerId, touch, armed:false};
    if (grip) { e.preventDefault(); begin(); }   // (the grip: at once, no hold)
    else if (d.touch) d.timer = setTimeout(begin, 350);
  });
  root.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.pid) return;
    const dist = Math.hypot(e.clientX - d.x0, e.clientY - d.y0);
    if (!d.armed) { if (d.touch) { if (dist > 8) { clearTimeout(d.timer); d = null; } return; } if (dist < 6) return; begin(); }
    e.preventDefault(); move(e.clientY);
  });
  root.addEventListener('touchmove', e => { if (d && d.armed) e.preventDefault(); }, {passive:false});
  root.addEventListener('contextmenu', e => { if (d && d.touch) e.preventDefault(); });
  // stop the browser starting a text selection on a long press inside a draggable row
  root.addEventListener('selectstart', e => { if (e.target.closest && e.target.closest(rowSel) || (e.target.parentElement && e.target.parentElement.closest(rowSel))) e.preventDefault(); });
  ['pointerup','pointercancel'].forEach(t => root.addEventListener(t, e => { if (d && e.pointerId === d.pid) finish(); }));
}
// Every other box that scrolls inside itself gets the same "▾ / ▴ scroll for more" strips (Menno, 18 Nov): Sections, the item picker, loot, sync, lists in dialogs. .shint marks one; .shmore / .shup say there's more
// below / above (app.css draws the strips as sticky pseudo-elements that take no room). A watcher on the page finds new
// ones as they're painted; each is measured on scroll and when it or its content changes size.
// (tooltips have no strips: their scrollbar is enough, Menno 25 Nov)
const HINT_SEL = '#jumpmenu,.ilist,.idet,.mbox.lootbox,.syncwin,.snlist,.owncard,.syncnudge .snbody';
const HINT_RO = window.ResizeObserver ? new ResizeObserver(es => es.forEach(e => { const b = e.target.closest('.shint'); if (b && b._hint) b._hint(); })) : null;
const HINT_OBS = new WeakSet();
function hintScroll(el){
  if (!el._hint) {
    el._hint = () => { const over = el.scrollHeight - el.clientHeight > 4;
      el.classList.toggle('shmore', over && el.scrollHeight - el.scrollTop - el.clientHeight > 10); el.classList.toggle('shup', over && el.scrollTop > 10); };
    el.classList.add('shint'); el.addEventListener('scroll', el._hint, {passive:true});
  }
  if (HINT_RO) {
    if (!HINT_OBS.has(el)) { HINT_OBS.add(el); HINT_RO.observe(el); }
    for (let i = 0; i < el.children.length; i++) {
      const c = el.children[i];
      if (!HINT_OBS.has(c)) { HINT_OBS.add(c); HINT_RO.observe(c); }
    }
  }
  el._hint();
}
let hintFrame = 0;
const hintAll = () => { hintFrame = 0; document.querySelectorAll(HINT_SEL).forEach(hintScroll); };
if (window.MutationObserver) new MutationObserver(ms => {
  if (hintFrame) return;
  for (let i = 0; i < ms.length; i++) {
    const a = ms[i].addedNodes, r = ms[i].removedNodes;
    for (let j = 0; j < a.length; j++) if (a[j].nodeType === 1) { hintFrame = requestAnimationFrame(hintAll); return; }
    for (let j = 0; j < r.length; j++) if (r[j].nodeType === 1) { hintFrame = requestAnimationFrame(hintAll); return; }
  }
}).observe(document.documentElement, { childList: true, subtree: true });
// Drawers that don't fit get a "scroll for more" strip until you reach the bottom (and a top one once scrolled).
// Binds its scroll and resize listeners once per box. On phones it also fits the box to the screen first (fitBox).
// The check waits until the box stands still (#51, Menno 11 Nov: the HP, Armour, Speed and Initiative windows showed a
// scroll bar and the strip for a moment although nothing overflowed). While the box or the fold around it is still
// animating open (grid row, fade, a desktop window's arrival), it is .settling: no scroll bar (app.css), no strip.
// Then it is measured, and again whenever it or its content changes size (ResizeObserver) and once the fonts are in.
// (a box that is hidden again is marked closed, so its next opening settles first)
const SCROLL_RO = window.ResizeObserver ? new ResizeObserver(es => es.forEach(e => { const b = e.target.closest('.restbox,.hpmenu'); if (!b) return;
  if (b.hidden) { b._open = false; return; } if (b._upd) b._upd(); })) : null;
// The page's scroll and resize reach every box through one listener each, for the boxes still on the page (#395: every
// full render() makes new drawer boxes, and each used to add two window listeners of its own that were never taken off,
// so a long session gathered hundreds, each run on every scroll and holding its old box)
const SCROLL_BOXES = new Set();
let scrollBound = false;
function scrollBoxes(box){
  SCROLL_BOXES.add(box); if (scrollBound) return; scrollBound = true;
  const each = fn => { for (const b of SCROLL_BOXES) if (!b.isConnected) SCROLL_BOXES.delete(b); else fn(b); };
  window.addEventListener('resize', () => each(b => b._upd && b._upd()));
  window.addEventListener('scroll', () => each(b => { if (!b.hidden) fitBox(b); }), {passive:true});
}
function markScroll(box){
  if (!box) return;
  fitBox(box);
  const upd = () => { if (box.hidden) return; fitBox(box);
    if (box.classList.contains('settling')) { box.classList.remove('more', 'moreup'); return; }
    // a few pixels of overflow (rounding, margins) shouldn't make a scroll bar: hide it then
    box.classList.remove('noscroll'); const over = box.scrollHeight - box.clientHeight;
    if (over > 0 && over <= 24) { box.classList.add('noscroll'); box.scrollTop = 0; }
    box.classList.toggle('more', !box.classList.contains('noscroll') && box.scrollHeight - box.scrollTop - box.clientHeight > 10); box.classList.toggle('moreup', box.scrollTop > 10); };
  box._upd = upd;
  if (!box.dataset.scrollhint) { box.dataset.scrollhint = '1'; box.addEventListener('scroll', upd, {passive:true}); scrollBoxes(box);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => upd()); }
  // watch the box and its content for size changes (re-observing the same element is a no-op)
  if (SCROLL_RO) { SCROLL_RO.observe(box); [...box.children].forEach(c => SCROLL_RO.observe(c)); }
  // settle: wait (at most 1 s) until nothing that can change the box's size or place still moves: an animation or
  // transition on the box or around it (the fold's grid row, a window's arrival). A pulse inside it doesn't count.
  const t0 = performance.now(), moving = () => document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.target
    && a.effect.target.nodeType === 1 && a.effect.target.contains(box));
  const settle = () => { if (moving() && performance.now() - t0 < 1000) { box._settle = setTimeout(settle, 50); return; }
    box.classList.remove('settling'); upd(); };
  const settleLater = () => { clearTimeout(box._settle); requestAnimationFrame(() => requestAnimationFrame(settle)); };
  // only a box that has just opened (or is still moving) settles; a repaint of an open, still box measures at once
  const fresh = !box._open || box.hidden; box._open = !box.hidden;
  if (!fresh && !box.classList.contains('settling')) { requestAnimationFrame(() => { if (moving()) { box.classList.add('settling'); settleLater(); } else upd(); }); return; }
  box.classList.add('settling'); settleLater();
}
// Phones: an open drawer (☰ menu, Quick roll, rests) reaches down to 10 px above the bottom of the screen, whatever
// sits above it in the header, so all three end at the same place and as much as possible fits in the scrolling part
// (Menno, 4 Nov: the menu stopped short of where Quick roll ended, and Quick roll ran past the screen's bottom edge,
// its last row and "scroll for more" strip cut off). Measured from where the box is on screen now, again whenever
// the page scrolls (the header has a banner above it on some sheets until it sticks) or the screen resizes. Desktop
// windows keep their CSS height (app.css).
function fitBox(box){
  if (!box || box.hidden || deskFine()) { if (box) box.style.maxHeight = ''; return; }
  // (without the opening animation's slide: its translateY would leave the box 8 px off once it lands)
  const tf = getComputedStyle(box).transform, m = /^matrix\(([^)]+)\)/.exec(tf), ty = m ? +m[1].split(',')[5] || 0 : 0;
  const top = Math.max(0, box.getBoundingClientRect().top - ty);
  // (with the tabs at the bottom, §15, it ends 10 px above that bar instead of the screen's edge)
  // (written only when it changes: a write makes the next read lay the page out again, and this runs on every scroll
  // while a drawer is open; job #54, 11 Nov)
  const mh = Math.max(260, Math.floor(window.innerHeight - tabBarH() - top - 10)) + 'px';
  if (box.style.maxHeight !== mh) box.style.maxHeight = mh;
}
// ── Scrolling stays in the box ───────────────────────────────────────────────────────────────────────────────
// A swipe or mouse wheel on an open drawer (☰ menu, Quick roll, rests, the HP drawer, ↕ Sections) or a dialog never scrolls the
// page behind it (Menno, 4 Nov: at the end of Quick roll's list the sheet behind moved on). The boxes have
// overscroll-behavior: contain (app.css), which stops the scroll passing on once a box is scrolling; this stops the
// rest: a gesture that starts when nothing under the finger can scroll that way any more (at the end of the list, or
// a box shorter than the screen) is cancelled. Sideways gestures (sliders, wide tables) and pinch zoom are left alone.
const SCROLL_TRAP = '#menubox,#rollbox,#restbox,#hpedit,.jumpmenu,.modal,.fbpop,.ownask';
// true when el or one of its parents up to root can still scroll by dy (down when dy > 0)
function canScrollY(el, dy, root){
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 1
      && (dy > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0)) return true;
    if (n === root) break;
  }
  return false;
}
// On the box's own border (2 px round the drawers) Chrome scrolls the page behind, not the box, whatever the box can still
// scroll (#1036): true when that's where the pointer or finger is. By place, not by target: Chrome hands a touch there to
// the nearest link inside. (A pixel either way: a box can start or end on part of one.)
function onBorder(root, x, y){
  const w = root.clientLeft, r = root.getBoundingClientRect(), at = d => d > -1 && d < w + 1;
  return !!w && (at(x - r.left) || at(r.right - x) || at(y - r.top) || at(r.bottom - y));
}
// The wheel and touchmove listeners must be able to cancel (passive: false), so they sit on the boxes themselves, added
// as each box appears (trapWatch), never on the document: a blocking listener on the document made every finger move
// and wheel turn anywhere on the page wait for the main thread, and the roll card's scrolling stuttered while dice
// rolled (#51, 11 Nov). Each acts only for the innermost box under the pointer (a dialog inside a drawer).
const trapWheel = e => {
  if (e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const root = e.target.closest && e.target.closest(SCROLL_TRAP);
  if (root === e.currentTarget && e.cancelable && (onBorder(root, e.clientX, e.clientY) || !canScrollY(e.target, e.deltaY, root))) e.preventDefault();
};
let trapTouch = null;   // the finger's last place while a touch that started in a box moves: { x, y, root, edge: it started on the box's border }
document.addEventListener('touchstart', e => {
  const root = e.touches.length === 1 && e.target.closest && e.target.closest(SCROLL_TRAP);
  const t = e.touches[0];
  trapTouch = root ? { x: t.clientX, y: t.clientY, root, edge: onBorder(root, t.clientX, t.clientY) } : null;
}, { passive: true });
const trapMove = e => {
  if (!trapTouch || trapTouch.root !== e.currentTarget || e.touches.length !== 1) return;
  const t = e.touches[0], dx = trapTouch.x - t.clientX, dy = trapTouch.y - t.clientY;
  if (Math.abs(dx) > Math.abs(dy) || !dy) return;
  trapTouch.x = t.clientX; trapTouch.y = t.clientY;
  if (e.cancelable && (trapTouch.edge || !canScrollY(e.target, dy, trapTouch.root))) e.preventDefault();
};
// put both listeners on every box in node (and node itself); adding the same listener twice is a no-op
const trapBind = node => { if (!node || node.nodeType !== 1) return;
  (node.matches(SCROLL_TRAP) ? [node] : []).concat([...node.querySelectorAll(SCROLL_TRAP)]).forEach(b => {
    b.addEventListener('wheel', trapWheel, { passive: false }); b.addEventListener('touchmove', trapMove, { passive: false }); }); };
// boxes come and go (render() rebuilds the header's drawers, dialogs are added to <body>): bind each new one
trapBind(document.documentElement);
if (window.MutationObserver) new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(trapBind)))
  .observe(document.documentElement, { childList: true, subtree: true });
// Keeps --cardh (app.css) at the height of the card at the bottom, 24 px of air included; unset while no card shows. The browser
// then scrolls a control that takes the focus clear of the card (#1280). The cards are children of <body>, whoever adds them.
const CARD_RO = window.ResizeObserver && new ResizeObserver(() => { const r = document.documentElement.style;
  const h = Math.max(0, ...[...document.querySelectorAll('.syncnudge')].map(c => c.offsetHeight));
  if (h) r.setProperty('--cardh', h + 24 + 'px'); else r.removeProperty('--cardh'); });
if (CARD_RO) new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.classList && n.classList.contains('syncnudge')) CARD_RO.observe(n); })))
  .observe(document.body, { childList: true });
// Confirmation sheets (rests, restore, healing) close themselves after a few seconds: a thin bar runs out,
// then the sheet slides away. Touching the sheet keeps it open.
const AUTOCLOSE_MS = 4000;   // restore and healing sheets; rest summaries pass 5000
// Closes the roll sheet after ms (default AUTOCLOSE_MS), unless it's touched (then it stays) or hovered (paused).
function autoCloseRoll(ms){
  ms = ms || AUTOCLOSE_MS;
  const card = $('#dock .roll'); if (!card) return; let keep = false;
  card.insertAdjacentHTML('beforeend', '<div class="autobar" aria-hidden="true" style="animation-duration:'+ms+'ms"></div>');
  card.addEventListener('pointerdown', () => { keep = true; card.classList.add('kept'); clearTimeout(t); }, {once: true});
  // mouse hover pauses the countdown (bar freezes), leaving resumes it with the time that was left
  let left = ms, t0 = Date.now(), t = 0;
  const go = () => { t0 = Date.now(); t = setTimeout(() => { if (!keep && card.isConnected && $('#dock .roll') === card) closeRoll(); }, left); };
  card.addEventListener('mouseenter', () => { if (keep) return; clearTimeout(t); left = Math.max(300, left - (Date.now() - t0)); card.classList.add('paused'); });
  card.addEventListener('mouseleave', () => { if (keep || !card.classList.contains('paused')) return; card.classList.remove('paused'); go(); });
  if (card.matches(':hover')) { card.classList.add('paused'); } else go();
}
