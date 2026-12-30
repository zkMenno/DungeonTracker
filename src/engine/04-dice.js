/* ============================================================================
   §4  DICE — random rolls, the roll dock (#dock, where result cards show) and swiping between its sheets
   Defines: r(), parseDice(), rollDice(), sum(), d20(), reduceMotion(), DIE_SVG, deskFine(), measureLater() /
   batchLayout() (a whole-page render measures once, a frame later), fitDock(), navArrow(),
   navLabel(), modalBox(), closeModal(), rollFrom / rollFocus() / rollBack() (keyboard focus on the roll card), showRoll(),
   closeRoll(), bindRollSwipe(), bindSwipeAway().
   Relies on: $ (§2). Calls functions from later files at run time: closeDrawer (§12), rollNav / rollPeek (§8).
   Registers document-level listeners as it loads: window resize (fitDock), a capturing click and Escape that close
   the open desktop window (Escape closes an open roll card first), and paneSync(), which keeps body.winopen (a desktop window is open) and body.paneopen (any
   drawer is open, any width) in step.
   ============================================================================ */
// ── Random rolls ───────────────────────────────────────────────────────────────────────────────────────────
// one die with n sides: 1…n
const r = n => 1 + Math.floor(Math.random()*n);
// "2d6+3" → {n:2, d:6} (the modifier is ignored); {n:0, d:0} when there are no dice
function parseDice(str){ const m = String(str).match(/(\d+)d(\d+)/); return m ? {n:+m[1], d:+m[2]} : {n:0, d:0}; }
// roll n dice of d sides → array of results
function rollDice(n,d){ const a=[]; for(let i=0;i<n;i++) a.push(r(d)); return a; }
// sum of an array
const sum = a => a.reduce((x,y)=>x+y,0);
// roll a d20 in a mode ('adv' / 'norm' / 'dis') → {dice, pick, …}: two dice for adv/dis, pick = the one that counts.
// luck / lucked / insp start empty for Halfling Luck and Heroic Inspiration rerolls (§8).
function d20(mode){
  const dice = mode==='norm' ? [r(20)] : [r(20), r(20)];
  return { pick: mode==='adv' ? Math.max(...dice) : mode==='dis' ? Math.min(...dice) : dice[0], dice, luck:[], lucked:[], insp:null };
}
// true when the OS asks for less animation
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// The motion curves of src/theme.css (--ease-out, --ease-in-out, --ease-drawer; DESIGN.md §4) for element.animate()
// and inline transitions. Never ease-in: it delays the moment the eye is on.
const EASE = { out:'cubic-bezier(.23,1,.32,1)', inOut:'cubic-bezier(.77,0,.175,1)', drawer:'cubic-bezier(.32,.72,0,1)' };
// a small d20 outline (also blown up for the d20 burst, §5)
const DIE_SVG = '<svg class="rolldie" viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M12 2.2l8.5 4.9v9.8L12 21.8l-8.5-4.9V7.1z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 7.5l4.3 7.6H7.7zM12 2.2v5.3M3.5 7.1l4.2 8M20.5 7.1l-4.2 8M3.5 16.9h4.2M20.5 16.9h-4.2M12 21.8v-6.7" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
let rollSwipeDX = 0;   // how far a swipe had dragged the sheet when it let go (the slide continues from there)

// ── Layout helpers and desktop windows ─────────────────────────────────────────────────────────────────────
// desktop layout (wide screen + mouse): the roll card fills the right-hand column and steps move vertically
// (one media query, kept: reading window.innerWidth on a phone makes the browser lay out the page there and then, in the
// middle of a tap's work; a media query's answer needs no layout. Job #54, 11 Nov.)
const DESK_FINE = matchMedia('(min-width:1040px) and (pointer:fine)');
const deskFine = () => DESK_FINE.matches;
// ── Folds (DESIGN.md §4) ────────────────────────────────────────────────────────────────────────────────────
// On phones the header drawers (#restbox, #menubox, #rollbox, #hpedit) sit in <div class="fold"><div class="foldin">box</div></div>.
// Opening and closing move the grid row 0fr ↔ 1fr and fade the content (app.css "Folds"): a transition, so a tap
// mid-way turns it round instead of restarting, and no height keyframe relayouts the sheet every frame. Without
// .shut the fold is simply open, so anything that shows a box without going through here still shows it whole.
// Desktop windows (>= 1040 px, fine pointer) have their own animation (modalin, winOut).
const FOLD_MS = 170;
// Key presses act at once (DESIGN.md §3.3; review-animations on #10, 11 Nov): while an Escape press, or a click that came
// from the keyboard (Enter or Space on a button: a trusted click with detail 0), is being handled, keyNow is true and folds,
// desktop windows, bubbles, content fades and the tour ring skip their motion. It drops back once the event is done.
let keyNow = false;
const keyOn = () => { keyNow = true; setTimeout(() => { keyNow = false; }, 0); };
addEventListener('keydown', e => { if (e.key === 'Escape') keyOn(); }, true);
addEventListener('click', e => { if (e.isTrusted && e.detail === 0) keyOn(); }, true);
// a desktop window opened from the keyboard skips its CSS entrance (.keyopen, app.css "desktop: rests and the ☰ menu")
const markKey = box => { if (box) box.classList.toggle('keyopen', keyNow); };
// A box opened from the keyboard (Rest, ☰; the HP drawer does the same, §12) takes focus at its first button, so a
// keyboard player lands inside it instead of behind it (#108, sweep #67 item 11). A tap leaves focus alone.
const focusIn = (box, kb) => { if (!box || !kb) return; const f = [...box.querySelectorAll('button, input, select, textarea, a[href]')]
  .find(x => !x.disabled && !x.classList.contains('winx') && x.offsetParent !== null); if (f) f.focus({ preventScroll: true }); };
const foldOf = box => { const f = box && box.parentElement && box.parentElement.parentElement; return f && f.classList.contains('fold') ? f : null; };
// fresh: the box was just shown, so start shut and then let go (the reflow makes the shut state the start of the
// transition). Not fresh (already open): only turns a fold that is closing round again.
function foldOpen(box, fresh){
  const f = foldOf(box); if (!f || deskFine()) return;
  if (keyNow) { clearTimeout(f._t); f.classList.remove('folding', 'shut'); return; }   // (from the keyboard: open at once)
  if (fresh) {   // (the paint just before may already have measured the box open: jump to shut without a transition first)
    clearTimeout(f._t); const fi = f.firstElementChild; f.classList.add('folding', 'shut'); f.style.transition = fi.style.transition = 'none'; void f.offsetHeight;
    f.style.transition = fi.style.transition = ''; }
  if (!f.classList.contains('shut')) return;
  clearTimeout(f._t); f.classList.remove('shut'); f._t = setTimeout(() => f.classList.remove('folding'), 260);
}
const foldShutting = box => { const f = foldOf(box); return !!(f && f.classList.contains('shut')); };
// fold the box shut, then done() (which hides it and clears it). Reopening before it ends cancels done().
function foldShut(box, done){
  const f = foldOf(box); if (!f || deskFine()) return done();
  if (keyNow) { clearTimeout(f._t); f.classList.remove('folding', 'shut'); return done(); }   // (Escape: shut at once)
  clearTimeout(f._t); f.classList.add('folding', 'shut');
  f._t = setTimeout(() => { f.classList.remove('folding', 'shut'); done(); }, FOLD_MS);
}
// ── Arrivals by transition (DESIGN.md §4) ──────────────────────────────────────────────────────────────────
// Toasts, the saved sheet, bubbles and the tips card come in by a CSS transition from @starting-style, not a keyframe
// animation (a transition turns round when it is interrupted). A browser without @starting-style gets the same
// start from a .pre class that is taken off one reflow after the element is in the page: enterPre(el) before
// appending it, enterGo(el) after (and after its position is set).
const STARTING = typeof CSSStartingStyleRule !== 'undefined';
const enterPre = el => { if (!STARTING) el.classList.add('pre'); };
const enterGo = el => { if (STARTING) return; void el.offsetHeight; el.classList.remove('pre'); };
// a drawer that changes its content while open: the new content fades in (reduced motion: the fade only)
const softIn = el => el && el.animate && !keyNow && el.animate(reduceMotion() ? [{opacity:0}, {opacity:1}] : [{opacity:0, transform:'translateY(-4px)'}, {opacity:1, transform:'none'}], {duration: reduceMotion() ? 150 : 180, easing: EASE.out});
// ── Measuring after a whole-page render ────────────────────────────────────────────────────────────────────
// render() (§13) writes the whole page; the parts that measure it (the tiles' fit, the tab strip's scroll and edge
// arrows, the header's bottom, the ↕ Sections button) then run once, together, in the next animation frame (before
// that frame is painted, so nothing shows unmeasured). Before (8 Nov), each forced its own layout of the half-built
// page: about 200 ms of a 0.5–0.8 s boot render on a 4× slowed phone.
// layoutQ: the measuring functions queued while render() writes (null when it isn't batching)
let layoutQ = null;
// The measuring functions call this first: true = queued for render()'s frame (return now), false = run now.
function measureLater(fn){ if (!layoutQ) return false; if (!layoutQ.includes(fn)) layoutQ.push(fn); return true; }
// Runs write() with the measuring queued, then the queue in one frame: the tiles first (dropping their icons can change
// the header's height), the ↕ Sections button (it takes its place from the tab strip on phones, #1042), the tab strip, and the header's bottom.
// A batch inside a batch joins the outer one.
function batchLayout(write){
  if (layoutQ) return write();
  layoutQ = [];
  try { write(); }
  finally {
    const q = layoutQ; layoutQ = null;
    const order = [fitTiles, fitHdr, paintJump, tabIntoView, tabEdges, fitDock];   // (fitHdr, §12: the name's size can change the header's height)
    requestAnimationFrame(() => order.filter(f => q.includes(f)).concat(q.filter(f => !order.includes(f))).forEach(f => {
      try { f(); } catch (e) { try { console.error(e); } catch (_) { /* no console */ } } }));
  }
}
// Sets the CSS variables the dock and desktop windows are placed with: --hdrB (bottom of the sticky header),
// --paneW (width of the tabbed column, desktop), --paneL (where the tab bar starts, to line it up with that column) and
// --nameB (bottom of the name and class line: the desktop ☰ menu window starts under it, #425).
function fitDock(){ if (measureLater(fitDock)) return; const tp = document.querySelector('.top'); if (tp) document.documentElement.style.setProperty('--hdrB', Math.round(tp.getBoundingClientRect().bottom)+'px');
  const nm = document.querySelector('.idrow .whodesk') || document.querySelector('.idrow .who h1'); if (nm) { const b = nm.getBoundingClientRect().bottom; if (b > 0) document.documentElement.style.setProperty('--nameB', Math.round(b)+'px'); }
  const pn = document.querySelector('.panes'); if (pn && deskFine()) document.documentElement.style.setProperty('--paneW', Math.round(pn.getBoundingClientRect().width)+'px');
  // desktop: line the tab bar up with the tabbed column
  const tw = document.querySelector('.top .wrap'); if (pn && tw && innerWidth >= 1040) { const r = pn.getBoundingClientRect(); if (r.width) document.documentElement.style.setProperty('--paneL', Math.max(0, Math.round(r.left - tw.getBoundingClientRect().left - parseFloat(getComputedStyle(tw).paddingLeft)))+'px'); } }
window.addEventListener('resize', () => { fitDock(); });
// arrows that point the way the steps move: up/down on desktop, left/right on phones
const navArrow = dir => deskFine() ? (dir==='back' ? '↓' : '↑') : (dir==='back' ? '←' : '→');
// On desktop the header drawer, menu, rest and Quick roll boxes are modal windows: returns the open one, or null.
// (On phones they are inline panels, so this is always null there.)
const modalBox = () => deskFine() ? ['#restbox','#menubox','#rollbox','#hpedit'].map(q => $(q)).find(b => b && !b.hidden) : null;
// close a desktop window by pressing its own close button (the header drawer has closeDrawer())
function closeModal(b){ if (b.id === 'hpedit') return closeDrawer(); const x = b.querySelector('[data-act="restclose"],[data-act="menu"],.x2'); if (x) x.click(); }
// a click outside the open window (but not on the dock, a bubble, a confirm dialog, dice waiting to be thrown, §6b,
// the dice maker opened from the menu, §18b, or the support, bug-report and add-to-home-screen windows, .fbpop)
// closes it and does nothing else; Esc closes it too unless a glossary bubble is open
document.addEventListener('click', e => {
  const b = modalBox(); if (!b || b.contains(e.target) || e.target.closest('#dock,#bubble,.cfm,.confirm,.throwfx,.dmaker,.fbpop')) return;
  e.stopPropagation(); e.preventDefault(); closeModal(b);
}, true);
// (on a phone the header drawers aren't windows: Escape closes an open one too, when no bubble is open, and the ☰ menu,
// Quick roll or the rest box when no dialog sits on top of them; the menu has no Aye to close it since 4 Nov)
// The roll card goes first: it sits on top of everything but a bubble or a dialog (those close themselves first, the
// dialogs in a capturing listener), so Escape closes it through its own × (edge-screens test, 8 Nov 2026).
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; const b = modalBox(), dk = $('#dock');
  if (dk && !dk.hidden && !$('#bubble') && !document.querySelector('.modal,.fbpop,.ownask,.throwfx,.dmaker')) { e.preventDefault();
    const x = dk.querySelector(':scope > .wrap > .roll [data-act="close"]'); if (x) x.click(); else closeRoll(); return; }
  if (b && !$('#bubble')) { e.preventDefault(); closeModal(b); }
  else if (!b && !$('#bubble') && typeof drawerKind !== 'undefined' && drawerKind && $('#hpedit') && !$('#hpedit').hidden) { e.preventDefault(); closeDrawer(); }
  else if (!b && !$('#bubble') && !document.querySelector('.modal,.fbpop,.ownask,.throwfx') && !(e.target.matches && e.target.matches('input[type=search]') && e.target.value)) {   // (a search with text: Escape empties it first)
    const d = ['#menubox','#rollbox','#restbox'].map(q => $(q)).find(x => x && !x.hidden); if (d) { e.preventDefault(); closeModal(d); } } });
// winopen: a desktop window is open; paneopen: any drawer or panel is open at any width (the menu, rest, Quick roll,
// the HP/conditions drawers), so the floating Sections button steps aside and never covers their Aye button
// (Menno, 1 Nov: it sat on the conditions' Aye on a phone). Set when one of the four boxes is shown or hidden (their
// hidden attribute, watched here), after each render (§13) and when the width crosses the desktop line; until #89 a
// 300 ms timer ran five lookups for the page's whole life.
const PANE_BOXES = ['#restbox','#menubox','#rollbox','#hpedit'];
function paneSync(){ document.body.classList.toggle('winopen', !!modalBox());
  document.body.classList.toggle('paneopen', PANE_BOXES.some(q => { const b = $(q); return b && !b.hidden; }));
  // the roll card is up (#dock shown): the Verify to join card steps aside so it never covers the card's buttons (#322)
  const dk = $('#dock'); document.body.classList.toggle('dockopen', !!(dk && !dk.hidden)); }
if (window.MutationObserver) new MutationObserver(ms => { if (ms.some(m => PANE_BOXES.includes('#' + m.target.id) || m.target.id === 'dock')) paneSync(); })
  .observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
addEventListener('resize', paneSync, { passive: true });
// a step button label: arrow after the text, except the ← back arrow on phones, which goes before it
const navLabel = (dir, t) => deskFine() || dir!=='back' ? t+' '+navArrow(dir) : navArrow(dir)+' '+t;

// ── The roll dock ──────────────────────────────────────────────────────────────────────────────────────────
// Keyboard focus (edge-screens test, 8 Nov 2026: each step redrew the card and focus fell back to the page, so the next
// Tab started from the top; closing left focus nowhere). showRoll remembers the control that opened the card from the
// keyboard (rollFrom, a ctlKey, §2) and, when the card was opened from the keyboard or focus was inside the card it
// replaces, puts focus on the new card's next primary control (rollFocus). closeRoll sends focus back (rollBack).
let rollFrom = '';
// the card on show (not the old one sliding away, which is appended to #dock as a ghost while it animates)
const rollCard = () => document.querySelector('#dock > .wrap > .roll');
// Focus in the new card: the control focused before (same ctlKey) when the card was repainted in place and still has
// it (a boost chip toggled), else its primary button ("Roll damage", "Aye"), the suggested option or the first other
// button. Never × (Enter there would close the card): while the dice are still rolling and × is all there is, the card
// itself takes focus (tabindex −1), and the repaint when they land moves it on to the primary button.
// rollHeld: the card had the keyboard focus. A veiled card (dice still rolling) can't take focus, so it falls to the page;
// the next repaint then still knows to put it back in the card (own-dice test, 8 Nov: focus ended on the page body).
let rollHeld = false;
function rollFocus(key, again){
  const c = rollCard(); if (!c) return; rollHeld = true;
  const bs = [...c.querySelectorAll('button')].filter(b => !b.disabled && b.offsetParent !== null && !b.classList.contains('x'));
  const f = (again && key ? bs.find(b => b.matches(key)) : null) || bs.find(b => b.classList.contains('primary')) || bs.find(b => b.classList.contains('done')) || bs.find(b => b.classList.contains('suggest')) || bs.find(b => !b.classList.contains('term')) || bs[0];   // a rule word (.term) only last: the result card's ✓ comes first
  if (f) return f.focus({ preventScroll: true });
  c.tabIndex = -1; c.focus({ preventScroll: true });
}
// After the card closes: focus back on the control that opened it, if focus was left in the closing card (or nowhere)
// and no new card opened meanwhile.
function rollBack(){
  if (!rollFrom) return; const k = rollFrom; rollFrom = '';
  setTimeout(() => { const a = document.activeElement, dk = $('#dock');
    if ((dk && !dk.hidden) || (a && a !== document.body && a.isConnected && !a.closest('#dock'))) return;
    const n = [...document.querySelectorAll(k)].find(x => !x.disabled && x.offsetParent !== null && !x.closest('#dock')); if (n) n.focus({ preventScroll: true }); }, 230);
}
// Show a result card in #dock. again = repaint the card in place (no entrance); trans = 'next' / 'prev' to slide
// between sheets (sideways on phones, up/down on desktop), or 'up' / 'down' for the older vertical step changes.
// The old card is kept as a fixed "ghost" while it animates away. Adds .landed (and .inked when fresh values show).
// Repaint in place (#51, 11 Nov: the card felt laggy on a phone). A tap that changes the card where it stands (a rider,
// a boost, "Roll again with advantage") used to rebuild all of it: the button just tapped was thrown away, so focus had
// to be put back (rollFocus lays the whole card out to find a button), the card's own listeners were bound again and
// its scroll and entry fades started over. morphInto patches the card instead: elements that stay the same are kept
// (attributes and text updated), only what changed is replaced. Freshly written numbers and flipping dice
// (.n:not(.still), .die.flip) are always new elements, so their ink-in animation plays as before.
function morphInto(a, b){
  // attributes: b's set wins, extras go (except the classes showRoll adds after a paint: landed, inked)
  for (const at of [...a.attributes]) if (!b.hasAttribute(at.name) && at.name !== 'style') a.removeAttribute(at.name);
  for (const at of [...b.attributes]) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  const an = [...a.childNodes], bn = [...b.childNodes];
  bn.forEach((n, i) => {
    const o = an[i];
    if (!o) return a.appendChild(n);
    if (o.nodeType === 3 && n.nodeType === 3) { if (o.data !== n.data) o.data = n.data; return; }
    const same = o.nodeType === 1 && n.nodeType === 1 && o.tagName === n.tagName && !n.matches('.n:not(.still), .die.flip')
      && !(o.tagName === 'DETAILS' && o.open !== n.hasAttribute('open'));   // (an open box that closed comes in new, and the reverse)
    if (same) morphInto(o, n); else a.replaceChild(n, o);
  });
  for (let i = bn.length; i < an.length; i++) an[i].remove();
}
function showRoll(html, again, trans){
  // A repaint in place of the card that is sliding away (closed with × or Escape in the last 200 ms) leaves it closed:
  // the dice landing just then, or a tap's in-place refresh, used to cancel the close and bring the card back with
  // focus on the page (#403: Escape a moment before a save's dice landed). A new card (again false) still opens.
  if (again && closeTimer) return;
  clearTimeout(closeTimer); closeTimer = null;   // a card closing just now must not hide this one (closeRoll)
  // keyboard focus (see rollFocus above): fkb = a keyboard player's control has focus, fin = focus is in the card
  const fa = document.activeElement, fkb = !!(fa && fa !== document.body && fa.matches && fa.matches(':focus-visible')),
    fin = !!(fa && fa.closest && fa.closest('#dock')) || (rollHeld && (!fa || fa === document.body) && !$('#dock').hidden), fkey = fin ? ctlKey(fa) : '', typing = fin && fa.matches('input,textarea,select');
  if (!fin && (fkb || $('#dock').hidden)) rollFrom = fkb ? ctlKey(fa) : '';
  // the header's measures (fitDock) place the desktop windows, not this card: refreshed a frame later when a card
  // opens, never on a card painted again (#76: it forced a whole-page layout inside every tap on the card)
  if ($('#dock').hidden) requestAnimationFrame(fitDock);
  // desktop: a roll made from inside the rest / menu window sits centred under it, at the window's width
  const dkw = $('#dock'); if (dkw) dkw.classList.toggle('inwin', !!(typeof modalBox === 'function' && modalBox()));
  const dk = $('#dock');
  const prev = !dk.hidden && dk.querySelector('.roll');
  again = again && prev;
  // trans: 'next' = the new sheet slides in from the right and the old one leaves left (like the tabs);
  //        'prev' = the reverse; 'up' / 'down' = vertical step changes (older flows). vert: desktop next / prev.
  const side = trans==='next' || trans==='prev', moving = !reduceMotion(), vert = side && deskFine();
  const cls = side ? ' again' : trans==='up' && prev ? ' stepup' : trans==='down' && prev ? ' again reveal' : again ? ' again' : '';
  let ghost = null;
  const dx0 = side ? rollSwipeDX : 0, s = trans==='next' ? 1 : -1;
  let W = 0;
  if ((trans==='down' || side) && prev && moving) {   // the old sheet keeps its spot (and any swipe offset) while it leaves
    // CSS zoom (desktop) scales these lengths too, so convert the on-screen box back to the element's own units
    const rc = prev.getBoundingClientRect(), z = parseFloat(getComputedStyle(prev).zoom) || 1; ghost = prev; W = rc.width + 16;
    ghost.style.cssText += ';position:fixed;left:'+(rc.left/z)+'px;top:'+(rc.top/z)+'px;width:'+(rc.width/z)+'px;margin:0;z-index:'+(vert && trans==='next' ? 30 : 31)+';pointer-events:none;transition:none;transform:none;opacity:1';
  }
  // the same card painted again where it stands (no slide, no ghost): patch it (morphInto above)
  const inPlace = !!(again && !ghost && !side && trans !== 'up' && trans !== 'down' && prev && prev.parentElement && prev.parentElement.parentElement === dk);
  if (inPlace) {
    const t = document.createElement('div'); t.innerHTML = '<div class="roll'+cls+'" role="status" aria-live="polite">'+html+'</div>';
    const keep = ['landed', 'inked'].filter(c => prev.classList.contains(c));
    morphInto(prev, t.firstChild); keep.forEach(c => prev.classList.add(c));
  } else dk.innerHTML = '<div class="wrap"><div class="roll'+cls+'" role="status" aria-live="polite">'+html+'</div></div>';
  dk.hidden = false; if (window.bgStill) window.bgStill();   // the background dice rest while a card is open (§20, #76)
  if (ghost) {
    dk.appendChild(ghost);
    // sideways: the two sheets move together like the tab carousel, no fading; down: drop away
    // desktop: 'next' slides the new sheet up over the old one (which waits underneath); 'prev' drops the current sheet down to reveal the previous
    const a = vert ? (trans==='next' ? ghost.animate([{opacity:1},{opacity:1}],{duration:360,fill:'forwards'})
                                     : ghost.animate([{transform:'none'},{transform:'translateY(calc(100% + 40px))'}],{duration:340,easing:EASE.inOut,fill:'forwards'}))
            : side ? ghost.animate([{transform:'none'},{transform:'translateX('+(-s*W - dx0)+'px)'}],{duration:300,easing:EASE.out,fill:'forwards'})
                   : ghost.animate([{transform:'none',opacity:1},{transform:'translateY(110%)',opacity:0}],{duration:260,easing:EASE.out,fill:'forwards'});
    a.onfinish = () => ghost.remove();
  }
  const roll = dk.querySelector('.roll'); if (!inPlace) bindRollSwipe(roll);
  // focus: a patched card still has the focused control (nothing to do); a new one gets it back (rollFocus)
  // (focus on the card itself, while the dice rolled, moves on to its primary button as before)
  if ((fkb || fin) && !typing && !(inPlace && fa && fa !== roll && roll.contains(fa))) rollFocus(fkey, again);
  if (vert && moving && trans==='next') { roll.style.position = 'relative'; roll.style.zIndex = '32'; roll.animate([{transform:'translateY(calc(100% + 40px))'},{transform:'none'}],{duration:360,easing:EASE.out}); }
  else if (side && moving && !vert) roll.animate([{transform: W ? 'translateX('+(s*W + dx0)+'px)' : 'translateX('+(s*100)+'%)'},{transform:'none'}],{duration:300,easing:EASE.out});
  if (reduceMotion()) { roll.classList.add('landed'); return; }
  // freshly rolled values are written into the sheet (CSS: .roll.inked); no number tumble any more
  if (roll.querySelector('.n:not(.still), .die.flip')) { roll.classList.add('inked','landed'); return; }
  roll.classList.add('landed');
}
// set by the 3D dice (§06) when the first throw happened inside a roll sheet: the "different dice?" note waits for it
let dicePromptAfterRoll = false;
// closeRoll's timer that hides the dock once the card has slid away; showRoll cancels it, so a roll that opens within
// those 200 ms isn't hidden with the old one
let closeTimer = null;
// Slides the roll sheet out ('left', 'right', else down) and hides the dock (× or Done/Confirm at the end of a roll);
// doesn't touch cur / checkRoll (§8). If the first
// throw asked to offer another dice set, that note appears once the sheet has gone.
function closeRoll(dir){
  rollHeld = false;
  const dk = $('#dock'), roll = dk.querySelector('.roll');
  if (typeof srToDone === 'function') srToDone();   // a one-card "Roll to" choice (§23) goes back to Table
  if (typeof ownDone === 'function') ownDone();   // the correction "✍️ I rolled physical dice" goes with its card (§23)
  rollBack();   // opened from the keyboard: focus goes back to its opener
  if (typeof ccPaint === 'function') setTimeout(ccPaint, 260);   // an open concentration check comes back once the card has gone (§8b, #346)
  if (dicePromptAfterRoll && typeof dicePromptMaybe === 'function') { dicePromptAfterRoll = false; setTimeout(dicePromptMaybe, 450); }
  if (typeof tipsBack === 'function') tipsBack();   // a tip that waited for the card comes back (§99, #1216)
  if (!roll || reduceMotion()) { dk.hidden = true; if (window.bgStill) window.bgStill(); return; }
  const to = dir === 'left' ? 'translateX(-120%)' : dir === 'right' ? 'translateX(120%)' : 'translateY(140%)';
  roll.classList.remove('stepup','reveal','rolling'); roll.style.animation = 'none';
  roll.style.transition = 'transform .2s '+EASE.out+', opacity .2s '+EASE.out; roll.style.transform = to; roll.style.opacity = '0';
  clearTimeout(closeTimer); closeTimer = setTimeout(() => { closeTimer = null; dk.hidden = true; if (window.bgStill) window.bgStill(); }, 200);
}
// ── Swipe gestures ─────────────────────────────────────────────────────────────────────────────────────────
// swipe gestures on a roll card: left = next sheet, right = previous sheet. Swipes never close it (× and Done do).
function bindRollSwipe(roll){ return bindSwipeAway(roll, closeRoll, {nav: rollNav, keepRight: true, peek: rollPeek, noClose: true}); }
// Generic swipe-to-dismiss for a card, with pointer events. close(dir) runs on a long or fast swipe. opts:
//   up       dismiss by swiping up instead of down
//   nav      nav(dir) tries to move to another sheet on a sideways swipe; returns true if it did
//   peek     peek(dir) returns the HTML of the sheet beside this one, shown and dragged along while swiping
//   keepRight  a swipe to the right never closes; noClose  no swipe ever closes (vertical drags are left to scrolling)
function bindSwipeAway(roll, close, opts){
  const UP = !!(opts && opts.up);
  let sx = 0, sy = 0, st = 0, dx = 0, dy = 0, active = false, id = null;
  // Peek: the previous / next sheet, placed beside this one (bottom-aligned, one card width + gap away) and dragged along
  let peekEl = null, peekDir = null, home = null;
  const dropPeek = animate => { const el = peekEl; peekEl = null; peekDir = null; if (!el) return;
    if (!animate) return el.remove();
    el.style.transition = 'transform .2s '+EASE.out; el.style.transform = 'translateX('+(el._side*(home.width+16))+'px)'; setTimeout(() => el.remove(), 220); };
  const makePeek = (html, dir) => {
    const el = document.createElement('div'); el.className = 'roll again peek'; el.setAttribute('aria-hidden','true'); el.innerHTML = html;
    el._side = dir === 'left' ? 1 : -1;
    el.style.cssText = 'position:fixed;left:'+home.left+'px;width:'+home.width+'px;bottom:'+(window.innerHeight - home.bottom)+'px;margin:0;z-index:31;pointer-events:none;transition:none';
    $('#dock').appendChild(el); return el;
  };
  roll.addEventListener('pointerdown', e => {
    if (e.target.closest('button,input,textarea,a,summary')) return;
    active = true; id = e.pointerId; sx = e.clientX; sy = e.clientY; st = Date.now(); dx = dy = 0; home = roll.getBoundingClientRect();
    roll.style.transition = 'none'; try { roll.setPointerCapture(id); } catch(_){}
  });
  roll.addEventListener('pointermove', e => {
    if (!active || e.pointerId !== id) return;
    dx = e.clientX - sx; dy = Math.max(0, UP ? sy - e.clientY : e.clientY - sy);   // one vertical direction counts
    const horiz = Math.abs(dx) > dy;
    if (horiz && opts && opts.peek) {
      const dir = dx < 0 ? 'left' : 'right';
      if (dir !== peekDir) { dropPeek(false); peekDir = dir; const h = opts.peek(dir); if (h) peekEl = makePeek(h, dir); }
      if (peekEl) { roll.style.transform = 'translateX('+dx+'px)'; roll.style.opacity = ''; peekEl.style.transform = 'translateX('+(dx + peekEl._side*(home.width+16))+'px)'; return; }
      if ((dir === 'right' && opts.keepRight) || opts.noClose) { roll.style.transform = 'translateX('+(dx*.3)+'px)'; roll.style.opacity = ''; return; }   // nothing there: rubber band
    } else if (peekEl) dropPeek(false);
    if (!horiz && opts && opts.noClose) { roll.style.transform = ''; roll.style.opacity = ''; return; }   // vertical: leave it to scrolling
    roll.style.transform = horiz ? 'translateX('+dx+'px)' : 'translateY('+(UP ? -dy : dy)+'px)';
    roll.style.opacity = String(1 - Math.min((horiz ? Math.abs(dx) : dy) / 220, .7));
  });
  const up = e => {
    if (!active || (e && e.pointerId !== id)) return; active = false;
    const dt = Math.max(1, Date.now() - st), horiz = Math.abs(dx) > dy, d = horiz ? Math.abs(dx) : dy;
    if ((d > 70 || (d > 30 && d / dt > 0.5)) && horiz && opts && opts.nav) {
      rollSwipeDX = dx; const went = opts.nav(dx < 0 ? 'left' : 'right'); rollSwipeDX = 0;
      if (went) { dropPeek(false); return; }   // the new sheet now sits exactly where the peek was
    }
    if (peekEl) dropPeek(true);
    const far = d > 70 || (d > 30 && d / dt > 0.5);
    if (far && !(opts && opts.noClose) && !(horiz && dx > 0 && opts && opts.keepRight)) return close(horiz ? (dx < 0 ? 'left' : 'right') : (UP ? 'up' : 'down'));
    roll.style.transition = 'transform .2s '+EASE.out+', opacity .2s'; roll.style.transform = ''; roll.style.opacity = '';
  };
  roll.addEventListener('pointerup', up);
  // the browser took over (e.g. scrolling a tall card): just settle back, never close
  roll.addEventListener('pointercancel', () => { if (!active) return; active = false; dropPeek(true); roll.style.transition = 'transform .2s '+EASE.out+', opacity .2s'; roll.style.transform = ''; roll.style.opacity = ''; });
}


