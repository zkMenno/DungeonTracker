/* ============================================================================
   §24 BACK — the phone's Back button (or gesture) goes one step back inside the sheet, not out of it (#1243;
   Menno, 30 Dec: "just go back to the previous screen in the character sheet").
   Defines: BACK_ON, BACK, backLayers, backSync, backStep.
   Relies on: menuOpen (§18), rollBoxOpen (§18d), drawerKind (§12), fbOpen (§8b), gmBtn (§11), closeJump (§14),
   goTab, animating (§15), ui, $.
   ============================================================================ */
// How it works: every step in (something opens, another tab) adds one entry to the browser's history while the player
// taps, so Back has a step to take; Chrome skips entries added without a tap. On Back: the top thing that is open closes, by the
// same rule as Escape (every window has one); with nothing open, the tab you were on before comes back; with no tab left,
// Back leaves the sheet, as always. A thing closed by its own × or by itself leaves its entry behind: the next step in
// uses it again, and a Back that finds nothing to do goes straight on out, so no press is ever wasted on it.
// Touch screens only: on a computer the browser's Back keeps leaving the sheet. Not in a frame (its history is the page's).
const BACK_ON = matchMedia('(pointer:coarse)').matches && window === window.parent;
// at: the entry we stand on (0: the sheet's own); trail: the tabs you came from, each at most once, the latest last
const BACK = { at: BACK_ON && history.state && history.state.dtBack || 0, trail: [], tab: null, going: false };
// how many things are open on top of each other
function backLayers(){
  const dk = $('#dock'), jm = $('#jumpmenu'), rb = $('#restbox');
  return document.querySelectorAll('.modal,.fbpop,.ownask,.throwfx,.dmaker,.ibox .idet').length + (dk && !dk.hidden ? 1 : 0) + ($('#bubble') ? 1 : 0)
    + (menuOpen || rollBoxOpen || drawerKind || rb && !rb.hidden ? 1 : 0) + (fbOpen ? 1 : 0) + (gmBtn() ? 1 : 0) + (jm && !jm.hidden ? 1 : 0);
}
// after a tap, a tab change or a window that comes in later: an entry for every step that has none yet
function backSync(shown){   // shown: showTab says so itself, also at the end of a slide
  if (!BACK_ON) return;
  if (BACK.tab === null) BACK.tab = ui.tab;
  if (!BACK.going && (shown || !animating) && ui.tab !== BACK.tab) { BACK.trail = BACK.trail.filter(t => t !== ui.tab && t !== BACK.tab).concat(BACK.tab); BACK.tab = ui.tab; }
  for (const need = BACK.trail.length + backLayers(); BACK.at < need;) history.pushState({ dtBack: ++BACK.at }, '');
}
// one step back; false: nothing was open and there is no tab to go back to
function backStep(){
  const jm = $('#jumpmenu');
  if (jm && !jm.hidden) { closeJump(); return true; }
  // (on the page, not on the field in focus: there Escape would only empty a search)
  if (backLayers()) { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true; }
  const t = BACK.trail.pop(); if (!t || !document.querySelector('.panel[data-panel="'+t+'"]')) return !!t && backStep();
  // (going: a slide that a second Back lands early shows its tab for a moment; that is no step of the player's)
  BACK.going = true; try { goTab(t); } finally { BACK.going = false; } BACK.tab = t; return true;
}
if (BACK_ON) {
  addEventListener('popstate', e => {
    const to = e.state && e.state.dtBack || 0, back = to < BACK.at; BACK.at = to;
    if (!back || backStep()) return;
    // nothing left to do here: on to the page before the sheet, or, when there is none, to the sheet's own entry
    history.go(-to - 1); if (to) setTimeout(() => { if (BACK.at === to) history.go(-to); }, 400);
  });
  ['click', 'keyup'].forEach(k => addEventListener(k, () => setTimeout(backSync, 0), true));
  new MutationObserver(backSync).observe(document.body, { childList: true });   // a window that opens a moment after its tap
}
