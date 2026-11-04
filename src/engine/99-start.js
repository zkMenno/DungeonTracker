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
// after a sync of some parts: the tracker takes D&D Beyond's values for what came in (§21), before the first paint
syncPartApply();
// draw the sheet, then connect the tracker and notes store (§17)
render();
unitWatch(); unitPass();   // feet and pounds, when chosen (§3b)
bootStore();
// web app: what changed after a sync, else (at most hourly) whether D&D Beyond has a newer version
if (window.SHEET && !VIEW) { syncChangedCard(); if (!$('#syncnudge')) setTimeout(syncCheck, 2500); }
// First-time tips (web app, your own sheet or a try-out sheet): three short pointers in a card at the bottom, the first
// time this device opens a sheet. Each tip outlines what it talks about. "Got it" or "Skip tips" ends them for good on
// this device (dt-tips). Not on a shared sheet (read-only) or the claude.ai sheets. Nothing blocks the sheet meanwhile.
const TIPS = [['{{plain:sheet.tips.t1title}}', '{{sheet.tips.t1}}', '#vitals'], ['{{plain:sheet.tips.t2title}}', '{{sheet.tips.t2}}', '[data-hit]|[data-act="rollflow"]'],
  ['{{plain:sheet.tips.t3title}}', '{{sheet.tips.t3}}', '[data-act="menu"]']];
function showTips(i){
  let box = $('#tips'); const off = () => document.querySelectorAll('.tiptarget').forEach(x => x.classList.remove('tiptarget'));
  if (i >= TIPS.length) { off(); if (box) box.remove(); try { localStorage.setItem('dt-tips', '1'); } catch (_) {} return; }
  if (!box) { box = document.createElement('section'); box.id = 'tips'; box.className = 'tipcard'; box.setAttribute('aria-label', '{{attr:sheet.tips.label}}'); document.body.appendChild(box); }
  const [t, body, target] = TIPS[i], last = i === TIPS.length - 1;
  box.innerHTML = '<div class="tiphead"><b>' + esc(t) + '</b><span class="small muted">' + (i + 1) + ' {{sheet.tips.of}} ' + TIPS.length + '</span></div><p>' + body + '</p>'
    + '<div class="tipfoot"><button type="button" class="linkbtn small" data-tip="end">{{sheet.tips.skip}}</button><button type="button" class="btn primary" data-tip="' + (i + 1) + '">' + (last ? '{{sheet.tips.done}}' : '{{sheet.tips.next}} →') + '</button></div>';
  // the first of its targets that's on the page (an Attack button; a sheet without weapons: the Roll tile)
  off(); const el = target.split('|').map(q => document.querySelector(q)).find(Boolean); if (el) el.classList.add('tiptarget');
  box.querySelectorAll('[data-tip]').forEach(b => b.addEventListener('click', () => showTips(b.dataset.tip === 'end' ? TIPS.length : +b.dataset.tip)));
}
if (window.SHEET && !VIEW && !window.SHEET.copy) { let seen = false; try { seen = !!localStorage.getItem('dt-tips'); } catch (_) { seen = true; }
  if (!seen) setTimeout(() => { if (!$('#syncnudge') && !document.querySelector('.modal')) showTips(0); }, 1500); }
// Every dice mention anywhere gets the dice style, whatever painted it (bubbles, drawers, dialogs, roll cards…)
new MutationObserver(ms => { ms.forEach(m => m.addedNodes.forEach(n => {
  if (n.nodeType === 1) decorate(n); else if (n.nodeType === 3 && n.parentElement) decorate(n.parentElement);
})); }).observe(document.body, {childList:true, subtree:true});
