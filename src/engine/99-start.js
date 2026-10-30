// ── §99 Start ──────────────────────────────────────────────────────────────────────────────────────────────
// The last file of the engine: everything above only defines things (and §23 starts asking the server for its
// table, which is async), so here the sheet is drawn and the stores connected, with every section's constants in place.
// (Before 29 Oct this lived at the end of §21, before §22/§23 had run: it only worked because SR was a var.)
// ── Start ──────────────────────────────────────────────────────────────────────────────────────────────────
// Every drawer repaint re-checks whether it needs the "scroll for more" strip: the three paint functions are
// replaced on window with wrappers that call markScroll (§18) after them; done before render() so the first paint
// is wrapped too.
[['paintMenu','#menubox'], ['paintRollBox','#rollbox'], ['paintRest','#restbox']].forEach(([fn, sel]) => {
  const orig = window[fn]; window[fn] = function(){ const r = orig.apply(this, arguments); markScroll($(sel)); return r; };
});
// draw the sheet, then connect the tracker and notes store (§17)
render();
unitWatch(); unitPass();   // feet and pounds, when chosen (§3b)
bootStore();
// web app: what changed after a sync, else (at most hourly) whether D&D Beyond has a newer version
if (window.SHEET && !VIEW) { syncChangedCard(); if (!$('#syncnudge')) setTimeout(syncCheck, 2500); }
// Every dice mention anywhere gets the dice style, whatever painted it (bubbles, drawers, dialogs, roll cards…)
new MutationObserver(ms => { ms.forEach(m => m.addedNodes.forEach(n => {
  if (n.nodeType === 1) decorate(n); else if (n.nodeType === 3 && n.parentElement) decorate(n.parentElement);
})); }).observe(document.body, {childList:true, subtree:true});
