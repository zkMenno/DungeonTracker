/* ============================================================================
   §15 TABS — moving between tabs: tab taps, ‹ › buttons, arrow keys, swipes
   Every way of changing tab ends in goTab()/showTab() (§14). Neighbouring tabs slide in as a carousel: the next
   panel gets .peek (absolutely placed beside the current one) and both move together, so the screen is never empty.
   Defines: isDesk, visTabs, tabLabel, paintPager, tabY, panesTop, keptY, keepPanesInView, panelOf, placePeek, clearPeek, slideTo, finishSlide, giftMark,
   goTab, wrapTab, stepTab, bump, tabEdges, bindTabs, setMsg; at load it adds the ← → key and touch-swipe listeners.
   Also where the strip sits on phones (top or bottom of the screen): tabsBottom, tabBarH, applyTabBar, fitTabBar,
   fitHpDrawer, setTabBar.
   Uses: TABS (§13), ui and saveUi (§03), closeTip (§16), deskFine, reduceMotion, measureLater, fitDock (§04),
   paintJump (§14), paintMenu, menuOpen and settingSaved (§18), $ and esc (§02).
   `animating` blocks a second slide (or swipe) until the current one has finished.
   ============================================================================ */

// ── Visible tabs ───────────────────────────────────────────────────────────────────────────────────────────
// true on desktop widths, where Stats is the left sidebar instead of a tab
const isDesk = () => window.matchMedia('(min-width:1040px)').matches;
// The tab keys shown on this screen size, in order (Stats is left out on desktop).
const visTabs = () => TABS.map(t=>t[0]).filter(k => !(k==='stats' && isDesk()));
// The label for a tab key (the key itself if it's unknown).
const tabLabel = k => (TABS.find(t=>t[0]===k)||[k,k])[1];

// ── Pager and scrolling ────────────────────────────────────────────────────────────────────────────────────
// Draw the ‹ previous / next › buttons and the page dots at the bottom of the open tab (both wrap around).
function paintPager(){
  const pg = $('#pager'); if (!pg) return;
  const v = visTabs(), prev = wrapTab(-1), next = wrapTab(1);
  pg.innerHTML = (prev ? '<button class="btn" data-act="tabprev">‹ '+esc(tabLabel(prev))+'</button>' : '<span></span>')
    + '<span class="small muted pagedots" aria-hidden="true">'+v.map(k=>'<i class="'+(k===ui.tab?'on':'')+'"></i>').join('')+'</span>'
    + (next ? '<button class="btn" data-act="tabnext">'+esc(tabLabel(next))+' ›</button>' : '<span></span>');
}
let animating = false;   // a slide is running: a new tab tap lands it at once first (goTab)
// Where each tab was scrolled to when the player left it (showTab, §14), until the page closes: Spells opens at the spell
// you cast last turn, not a screen and a half above it (#1216).
const tabY = {};
// Tab k's kept place as a page scroll, or null: none, or no further down than the top of the panels (panesTop).
const panesTop = () => { const panes = $('#panes'), top = $('.top');
  return panes && top ? Math.max(0, panes.getBoundingClientRect().top + window.scrollY - (top.offsetHeight - hdrUpNow()) - 10) : Infinity; };   // (the name's row is scrolled away then, #78)
const keptY = k => tabY[k] > panesTop() ? tabY[k] : null;
// After a switch without a slide: go to where the open tab was left, else up to the top of the panels (never down).
function keepPanesInView(){ const y = keptY(ui.tab) ?? Math.min(window.scrollY, panesTop()); if (y !== window.scrollY) window.scrollTo({top: y}); }
// ── Carousel ───────────────────────────────────────────────────────────────────────────────────────────────
// The next tab rides in beside the current one (with a small gap), so there is never an empty moment.
// Used by tab taps, the ‹ › buttons, arrow keys and swipes.
const SLIDE_GAP = 20;   // px between the two panels while they slide
// The panel element for a tab key.
const panelOf = k => document.querySelector('.panel[data-panel="'+k+'"]');
// Show a neighbouring panel beside the current one (.peek), lined up with what's on screen: its top is moved to
// just under the sticky header, or to where the player left that tab (tabY). Returns that offset in px, so finishSlide can keep the new panel where it was seen.
function placePeek(el){
  if (spellsDirty && el && el.dataset && el.dataset.panel === 'spells') paintSpells(true);   // it was skipped while hidden (§8b)
  if (growDirty && el && el.dataset && el.dataset.panel === 'grow') paintGrow();   // built when first seen (§11b)
  const panes = $('#panes'), top = $('.top'); if (!panes || !el) return 0;
  const hb = top ? top.getBoundingClientRect().bottom : 0, pt = panes.getBoundingClientRect().top;
  const kept = keptY(el.dataset.panel), off = kept === null ? Math.max(0, hb + 8 - pt) : window.scrollY - kept;
  el.classList.add('peek'); el.style.top = off + 'px'; el.style.transition = 'none';
  if (off < 0) el.style.clipPath = 'inset('+(-off)+'px -20px 0 -20px)';   // left far down, seen from the page's top: what lies above the panels stays hidden
  return off;
}
// Undo placePeek: the panel goes back to normal flow with no inline position.
function clearPeek(el){ if (!el) return; el.classList.remove('peek'); el.style.top = el.style.transform = el.style.transition = el.style.opacity = el.style.clipPath = ''; }
// Slide both panels to the end: cur from fromDx to -dir·(w+gap) (off screen), next from dir·(w+gap)+fromDx to 0.
// dir 1 = forward (next comes from the right). fromDx is where a swipe left them. The duration scales with the
// distance still to go (140–320 ms); done runs just after.
// The running slide's end, so a tap during it can finish it at once and go on (DESIGN.md §4: never drop input).
let slideT = 0, slideFin = null;
function slideTo(cur, next, dir, fromDx, w, done){
  const dist = w + SLIDE_GAP, left = Math.abs(-dir*dist - fromDx) / dist;
  const ms = Math.round(140 + 180 * Math.min(1, left));
  const ease = EASE.out;
  [cur, next].forEach(el => { el.style.transition = 'transform '+ms+'ms '+ease; });
  cur.getBoundingClientRect();
  cur.style.transform = 'translateX('+(-dir*dist)+'px)';
  next.style.transform = 'translateX(0px)';
  slideFin = done; slideT = setTimeout(() => { slideFin = null; done(); }, ms + 20);
}
// After a slide: clear the inline styles, make k the open tab, and scroll so the new panel stays where it was on
// screen (off = its peek offset) or, without an offset, so the panel top is visible.
function finishSlide(cur, next, k, off){
  cur.style.transition = cur.style.transform = cur.style.opacity = '';
  clearPeek(next);
  const y = Math.max(0, window.scrollY - off);   // (before showTab: a shorter tab lets the browser pull the page up)
  showTab(k);
  if (off) window.scrollTo({top: y});   // keep the new section exactly where it was on screen
  else keepPanesInView();
  animating = false;
}
// Go to tab k with a slide. dir (1 forward, -1 back) defaults to the tab's position relative to the open one.
// Closes any tooltip first. With reduced motion (or a missing panel) it just switches.
function goTab(k, dir){
  if (animating && slideFin) { clearTimeout(slideT); const f = slideFin; slideFin = null; f(); }   // a tap mid-slide: land it now, then go on
  if (animating || k === ui.tab) return;
  const v = visTabs(); if (dir == null) dir = v.indexOf(k) > v.indexOf(ui.tab) ? 1 : -1;
  const cur = document.querySelector('.panel.on'), next = panelOf(k);
  closeTip();
  if (!cur || !next || reduceMotion()) { showTab(k); keepPanesInView(); return; }
  animating = true;
  const w = cur.offsetWidth || window.innerWidth;
  const off = placePeek(next);
  next.style.transform = 'translateX('+(dir*(w+SLIDE_GAP))+'px)';
  slideTo(cur, next, dir, 0, w, () => finishSlide(cur, next, k, off));
}
// The neighbouring tab key in direction dir (-1 / 1), wrapping round at the ends.
const wrapTab = (dir) => { const v = visTabs(), i = v.indexOf(ui.tab); return v[(i + dir + v.length) % v.length]; };
// Step one tab back or forward (‹ › buttons, arrow keys); bumps instead when there is nowhere to go (one tab only).
// instant (the arrow keys, or ‹ › pressed with Enter or Space: keyNow, #151): switch with no slide or bump, since key
// presses never animate (DESIGN.md §3).
function stepTab(dir, instant){ const k = wrapTab(dir); instant = instant || keyNow;
  if (instant) { if (k && k !== ui.tab && !animating) { const onTab = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('#tabs'));
    closeTip(); showTab(k); keepPanesInView();
    // focus follows the selected tab when it was on the tab bar, so the next arrow or Enter acts on it (#108, sweep #67 item 12)
    if (onTab) { const t = document.querySelector('#tabs .tab[data-tab="'+k+'"]'); if (t) t.focus({ preventScroll: true }); } } return; }
  if (k && k !== ui.tab) goTab(k, dir); else bump(dir); }
// A small rubber-band nudge of the open panel, for a step that can't go anywhere.
function bump(dir){
  const cur = document.querySelector('.panel.on'); if (!cur || reduceMotion()) return;
  cur.animate([{transform:'translateX(0)'},{transform:'translateX('+(-dir*14)+'px)'},{transform:'translateX(0)'}], {duration:220, easing:'ease-out'});
}
// ── Keys and swipes ────────────────────────────────────────────────────────────────────────────────────────
// keyboard: ← / → step tabs, unless you're typing or holding a modifier, or a window or drawer is open over the sheet
// (QA 26 Nov, #12: an arrow pressed in the Rest window flipped the tab behind it)
const overSheet = () => !!(menuOpen || rollBoxOpen || drawerKind
  || document.querySelector('[aria-modal="true"], .modal, .fbpop, .donepop, #restbox:not([hidden])'));
document.addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const t = e.target; if (t && (t.closest('input,textarea,select,[contenteditable]') )) return;
  if (overSheet()) return;
  e.preventDefault(); stepTab(e.key === 'ArrowRight' ? 1 : -1, true);
});
// Touch: the open panel and both neighbours follow the finger. A swipe is taken once it moves LOCK px and is mostly
// sideways; it commits at COMMIT of the width or a quick flick (FLICK px/ms over 24 px), else springs back.
// Ignored near the screen edges (the phone's back gesture), on fields, the tab strip, bubbles and [data-noswipe].
// The touchmove listener that drags the panels has to be able to stop the page scrolling (passive: false), so it sits on
// #panes only (bindTabs adds it after every render), never on the document: a blocking listener on the document made
// every finger move anywhere wait for the main thread, so the roll card's own scrolling stuttered while dice rolled (#51).
let TAB_MOVE = null;
(() => {
  const EDGE = 20, COMMIT = 0.25, FLICK = 0.25, LOCK = 10;   // FLICK 0.5 → 0.25 px/ms (10 Nov): a quick flick is enough
  // mode: null (no swipe) → 'pending' (finger down) → 'h' (a sideways swipe); prev/next are the peeking panels
  let sx = 0, sy = 0, st = 0, dx = 0, mode = null, cur = null, w = 1, prev = null, next = null, offP = 0, offN = 0;
  document.addEventListener('touchstart', e => {
    mode = null;
    if (animating || e.touches.length !== 1) return;
    const t = e.touches[0], tgt = e.target;
    if (!tgt.closest || !tgt.closest('#panes')) return;
    if (tgt.closest('input,textarea,select,.tabs,.bubble,[data-noswipe]')) return;
    if (t.clientX < EDGE || t.clientX > window.innerWidth - EDGE) return;   // leave the phone's back gesture alone
    sx = t.clientX; sy = t.clientY; st = Date.now(); dx = 0; mode = 'pending';
    cur = document.querySelector('.panel.on'); w = (cur && cur.offsetWidth) || window.innerWidth;
  }, {passive:true});
  TAB_MOVE = e => {
    if (!mode || !cur) return;
    const t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
    if (mode === 'pending') {
      if (Math.abs(mx) < LOCK && Math.abs(my) < LOCK) return;
      mode = Math.abs(mx) > Math.abs(my) * 1.3 ? 'h' : null;   // mostly vertical = normal scrolling
      if (!mode) return;
      closeTip(); cur.style.transition = 'none';
      const kp = wrapTab(-1), kn = wrapTab(1);
      if (kp && kp !== ui.tab) { prev = panelOf(kp); offP = placePeek(prev); }
      if (kn && kn !== ui.tab && kn !== kp) { next = panelOf(kn); offN = placePeek(next); }
    }
    e.preventDefault();
    dx = mx;
    cur.style.transform = 'translateX('+dx+'px)';
    if (prev) prev.style.transform = 'translateX('+(dx - w - SLIDE_GAP)+'px)';
    if (next) next.style.transform = 'translateX('+(dx + w + SLIDE_GAP)+'px)';
  };
  // Finger up: commit to the neighbour (slide the rest of the way) or spring all panels back.
  const end = () => {
    if (mode !== 'h' || !cur) { mode = null; return; }
    mode = null;
    const dt = Math.max(1, Date.now() - st), dir = dx < 0 ? 1 : -1;
    const target = dir === 1 ? next : prev, other = dir === 1 ? prev : next, k = wrapTab(dir), off = dir === 1 ? offN : offP;
    const commit = target && (Math.abs(dx) >= w * COMMIT || (Math.abs(dx) / dt > FLICK && Math.abs(dx) > 24));
    const c = cur; cur = null;
    if (!commit) {
      const ease = 'transform .22s '+EASE.out;
      [c, prev, next].forEach(el => { if (el) el.style.transition = ease; });
      c.style.transform = 'translateX(0px)';
      if (prev) prev.style.transform = 'translateX('+(-w - SLIDE_GAP)+'px)';
      if (next) next.style.transform = 'translateX('+(w + SLIDE_GAP)+'px)';
      const p = prev, n = next; prev = next = null;
      setTimeout(() => { c.style.transition = c.style.transform = ''; clearPeek(p); clearPeek(n); }, 240);
      return;
    }
    animating = true;
    clearPeek(other); prev = next = null;
    slideTo(c, target, dir, dx, w, () => finishSlide(c, target, k, off));
  };
  document.addEventListener('touchend', end, {passive:true});
  document.addEventListener('touchcancel', end, {passive:true});
})();
// ── Tab strip ──────────────────────────────────────────────────────────────────────────────────────────────
// Touch screens: show the strip's fade and ‹ › arrows (.can-l / .can-r) on the side where more tabs are hidden.
// Desktop with a mouse: no arrows; if the tabs don't fit, add .tight, .tighter, .tightest one by one (tighter spacing,
// smaller text, and only then the other tabs' icons: app.css) until they do, so every tab stays visible.
function tabEdges(){
  if (measureLater(tabEdges)) return;   // (during render(): once, in its frame, §4 batchLayout)
  const nav = $('#tabs'), w = $('#tabwrap'); if (!nav || !w) return;
  if (deskFine()) {
    w.classList.remove('tight', 'tighter', 'tightest');
    if (nav.scrollWidth > nav.clientWidth + 1) w.classList.add('tight');
    if (nav.scrollWidth > nav.clientWidth + 1) w.classList.add('tighter');
    if (nav.scrollWidth > nav.clientWidth + 1) w.classList.add('tightest');
    w.classList.remove('can-l', 'can-r'); return giftMark();
  }
  const max = nav.scrollWidth - nav.clientWidth;
  w.classList.toggle('can-l', nav.scrollLeft > 4);
  w.classList.toggle('can-r', nav.scrollLeft < max - 4);
  giftMark();
}
// Wire up the tab strip after a render: re-check its edges on scroll and on resize of the strip or any tab (web fonts
// arriving resize the tabs; §12 FONTS_DONE re-checks too). (The keys and swipes are bound once at load, above.)
// The mark on Gear while a gift or an ask waits for the player's answer (§11 giftNews). It lies on the tab's corner, so the
// strip doesn't move when it comes or goes; its words are for screen readers. On a phone Gear is often out of sight: then
// the strip's arrow to it carries the mark too.
function giftMark(){
  const nav = $('#tabs'), w = $('#tabwrap'), t = nav && nav.querySelector('.tab[data-tab="gear"]'); if (!t || !w) return;
  const on = !VIEW && giftOffers().length + giftAsks().length > 0;
  const put = (el, yes, in_) => { const m = el.querySelector('.giftmark'); if (m && !yes) m.remove(); else if (yes && !m) el.insertAdjacentHTML('beforeend', '<span class="giftmark dot e" style="position:absolute;'+in_+'</span>'); };
  if (on) t.style.position = 'relative';
  put(t, on, 'top:3px;right:6px"><span class="vh">, {{gear.gift.title}}</span>');
  const m = on ? t.querySelector('.giftmark').getBoundingClientRect() : null, n = nav.getBoundingClientRect();
  ['l', 'r'].forEach(k => { const a = w.querySelector('.tabarrow.' + k); if (!a) return; const can = w.classList.contains('can-' + k);
    put(a, on && can && ui.tab !== 'gear' && (k === 'r' ? m.left > n.right - 34 : m.right < n.left + 34), 'top:-3px;right:-3px" aria-hidden="true">'); });
}
function bindTabs(){
  const pn = $('#panes'); if (pn && TAB_MOVE) pn.addEventListener('touchmove', TAB_MOVE, {passive:false});   // the swipe (above)
  const nav = $('#tabs'); if (!nav) return;
  nav.addEventListener('scroll', tabEdges, {passive:true});
  // the strip and its tabs change size when desktop lines it up with the column, or when the fonts arrive
  // one observer at a time: render() calls this again (added items, sync), so the old one is let go first
  // (the bottom bar's height follows the tabs too: fitTabBar; and the HP drawer is kept above that bar: fitHpDrawer)
  if (window.ResizeObserver) { if (bindTabs.ro) bindTabs.ro.disconnect(); const ro = bindTabs.ro = new ResizeObserver(() => { tabEdges(); fitTabBar(); fitHpDrawer(); }); ro.observe(nav); [...nav.children].forEach(t => ro.observe(t));
    const hp = $('#hpedit'); if (hp) ro.observe(hp); }
  tabEdges();
}
window.addEventListener('resize', () => { applyTabBar(); tabEdges(); });

// ── Tabs at the bottom (phones and tablets) ────────────────────────────────────────────────────────────────
// Menno, 8 Nov: on a phone the tab strip can sit at the bottom of the screen, in thumb reach, instead of under the
// tiles. ☰ → Customise → Tabs: Top | Bottom (tabBarRow, §18) saves ui.tabBar = 'bottom' on this device (one of the
// UI_DEVICE keys, §3); top is the default (no key). Desktop widths (isDesk) always keep their tab bar in the header,
// so body.tabsbottom is only set below them, and dropped again when the window grows past them.
// How: the strip's wrapper (#tabbar, §13) is display:contents at the top and a bar fixed to the bottom edge otherwise
// (app.css "Tabs at the bottom"), with the header's wavy rope on its top edge. Its height, the iPhone home bar's safe
// area included, goes into --tbh on <html>: CSS lifts what sits at the bottom of the screen above it (↕ Sections and
// its menu, the roll card, "saved" notes, tips) and pads the page so its last line clears it; tabBarH() gives the same
// height to what's placed in JS (the drawers, fitBox §18c; tooltips, §16; the HP drawer, below). While typing on a
// phone (body.typing, §19) the bar steps aside, so the keyboard and the field get the room.
const tabsBottom = () => ui.tabBar === 'bottom' && !isDesk();
// the bottom bar's height on screen now, in px (0 with the tabs at the top, or while typing)
const tabBarH = () => {
  const b = document.body; if (!b.classList.contains('tabsbottom') || b.classList.contains('typing')) return 0;
  const bar = $('#tabbar'); return bar ? Math.round(bar.getBoundingClientRect().height) : 0;
};
// Puts the strip where this device wants it (render() and every resize), then measures the bar (fitTabBar).
function applyTabBar(){
  document.body.classList.toggle('tabsbottom', tabsBottom());
  fitTabBar();
}
// --tbh = the bar's height (unset at the top: the CSS falls back to the safe area alone). Waits for render()'s frame.
function fitTabBar(){
  if (measureLater(fitTabBar)) return;
  const h = tabBarH(), root = document.documentElement.style;
  if (h) { if (root.getPropertyValue('--tbh') !== h + 'px') root.setProperty('--tbh', h + 'px'); } else root.removeProperty('--tbh');
}
// The HP / Armour / Conditions drawer (#hpedit, under the tiles on phones) ends 10 px above the screen's bottom, or
// above the bottom bar, and scrolls in itself past that: §18c fitBox does both (it subtracts the bar's height), the
// same as the menu and Quick roll (merge of the bottom tab bar and the header's drawer fix, 8 Nov).
function fitHpDrawer(){ const box = $('#hpedit'); if (box && !box.hidden) fitBox(box); }
// Picks where the tabs sit ('top' or 'bottom') for this device, from the ☰ menu, and says it was saved.
function setTabBar(p){
  if (p === 'bottom') ui.tabBar = 'bottom'; else delete ui.tabBar;
  saveUi(); applyTabBar(); fitHpDrawer(); paintJump(); tabIntoView(); tabEdges(); fitDock();
  if (typeof menuOpen !== 'undefined' && menuOpen) paintMenu();
  if (typeof settingSaved === 'function') settingSaved(p === 'bottom' ? '{{plain:menu.tabs.savedBottom}}' : '{{plain:menu.tabs.savedTop}}');
}

// ── Message line ───────────────────────────────────────────────────────────────────────────────────────────
// Show a message in #syncmsg under the header (sync status, move results…); empty hides it. html is inserted as HTML,
// so callers escape anything from data.
function setMsg(html){ const m = $('#syncmsg'); if (!m) return; m.hidden = !html; m.innerHTML = html||''; }


