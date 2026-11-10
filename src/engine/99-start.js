// ── §99 Start ──────────────────────────────────────────────────────────────────────────────────────────────
// The last file of the engine: everything above only defines things (and §23 starts asking the server for its
// table, which is async), so here the sheet is drawn and the stores connected, with every section's constants in place.
// (Before 29 Oct this lived at the end of §21, before §22/§23 had run: it only worked because SR was a var.)
// ── Start ──────────────────────────────────────────────────────────────────────────────────────────────────
// ☰ → Dice rolling → Long roll animations (§6b): the CSS keeps the old number reveal under body.longrolls
document.body.classList.toggle('longrolls', !!ui.longRolls);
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
// which display settings this device uses, anonymously, at most weekly (§98; web app only, off with "Count my visits")
if (window.SHEET && !VIEW) setTimeout(sendPrefStats, 20000);
// First-time tips (web app, your own sheet or a try-out sheet): three short pointers in a card at the bottom, the first
// time this device opens a sheet. Each tip outlines what it talks about. "Got it" or "Skip tips" ends them for good on
// this device (dt-tips). Not on a shared sheet (read-only) or the claude.ai sheets. Nothing blocks the sheet meanwhile.
const TIPS = [['{{plain:sheet.tips.t1title}}', '{{sheet.tips.t1}}', '#vitals'], ['{{plain:sheet.tips.t2title}}', '{{sheet.tips.t2}}', '[data-hit]|[data-act="rollflow"]'],
  ['{{plain:sheet.tips.t3title}}', '{{sheet.tips.t3}}', '[data-act="menu"]']];
function showTips(i){
  let box = $('#tips'); const off = () => { document.querySelectorAll('.tiptarget').forEach(x => x.classList.remove('tiptarget')); tipSpot(null); };
  if (i >= TIPS.length) { off(); if (box) box.remove(); try { localStorage.setItem('dt-tips', '1'); } catch (_) {} return; }
  if (!box) { box = document.createElement('section'); box.id = 'tips'; box.className = 'tipcard'; box.setAttribute('aria-label', '{{attr:sheet.tips.label}}'); enterPre(box); document.body.appendChild(box); enterGo(box); }
  const [t, body, target] = TIPS[i], last = i === TIPS.length - 1;
  box.innerHTML = '<div class="tiphead"><b>' + esc(t) + '</b><span class="small muted">' + (i + 1) + ' {{sheet.tips.of}} ' + TIPS.length + '</span></div><p>' + body + '</p>'
    + '<div class="tipfoot"><button type="button" class="linkbtn small" data-tip="end">{{sheet.tips.skip}}</button><button type="button" class="btn primary" data-tip="' + (i + 1) + '">' + (last ? '{{sheet.tips.done}}' : '{{sheet.tips.next}} →') + '</button></div>';
  // the first of its targets that's on the page (an Attack button; a sheet without weapons: the Roll tile)
  // (the ring stays between steps so it can glide to the next target, tipSpot; it goes only when a step has no target)
  document.querySelectorAll('.tiptarget').forEach(x => x.classList.remove('tiptarget')); const el = target.split('|').map(q => document.querySelector(q)).find(Boolean);
  if (el) { el.classList.add('tiptarget'); try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {} tipSpot(el); } else tipSpot(null);
  box.querySelectorAll('[data-tip]').forEach(b => b.addEventListener('click', () => showTips(b.dataset.tip === 'end' ? TIPS.length : +b.dataset.tip)));
}
// The spotlight (Menno, 8 Nov: the outlined button alone wasn't clear): the rest of the screen dims and only what the
// tip talks about stays lit, with a brass ring. Two fixed layers: #tipdim covers the screen with a hole cut out
// (clip-path, even-odd), #tipspot is the ring around the hole. (A box with a huge shadow as the dim layer didn't paint
// on the web sheet.) Both ignore taps (pointer-events:none), so the sheet still works under them, as the tips promise.
// They follow the target while the page scrolls or resizes; tipSpot(null) removes them.
function tipSpot(el){
  let s = $('#tipspot'), d = $('#tipdim'); if (tipSpot.stop) { tipSpot.stop(); tipSpot.stop = null; }
  if (!el) { if (s) s.remove(); if (d) d.remove(); return; }
  if (!d) { d = document.createElement('div'); d.id = 'tipdim'; d.setAttribute('aria-hidden', 'true'); document.body.appendChild(d); }
  if (!s) { s = document.createElement('div'); s.id = 'tipspot'; s.setAttribute('aria-hidden', 'true'); document.body.appendChild(s); }
  // The ring is placed at its final box at once; moving to the next tip's target it glides there by transform from the old
  // box (FLIP: translate and scale, 240 ms, only on a change of target; following a scroll it just moves). Reduced motion or a key press (Next by Enter): no glide.
  const place = (glide) => { const r = el.getBoundingClientRect(), pad = 6, x1 = r.left - pad, y1 = r.top - pad, x2 = r.right + pad, y2 = r.bottom + pad, prev = s._box;
    s._box = { x1, y1, x2, y2 };
    Object.assign(s.style, { left: x1 + 'px', top: y1 + 'px', width: (x2 - x1) + 'px', height: (y2 - y1) + 'px' });
    // the dim layer's hole: the same box as a polygon (same points, so it can be animated from the old one)
    const hole = b => 'polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ' + b.x1 + 'px ' + b.y1 + 'px, ' + b.x1 + 'px ' + b.y2 + 'px, ' + b.x2 + 'px ' + b.y2 + 'px, ' + b.x2 + 'px ' + b.y1 + 'px, ' + b.x1 + 'px ' + b.y1 + 'px)';
    d.style.clipPath = hole(s._box);
    if (glide === true && prev && s.animate && !reduceMotion() && !keyNow) {   // (moving across the screen: ease-in-out, DESIGN.md §4)
      const t = { duration: 240, easing: EASE.inOut };
      s.animate([{ transformOrigin: '0 0', transform: 'translate(' + (prev.x1 - x1) + 'px,' + (prev.y1 - y1) + 'px) scale(' + ((prev.x2 - prev.x1) / (x2 - x1)) + ',' + ((prev.y2 - prev.y1) / (y2 - y1)) + ')' }, { transformOrigin: '0 0', transform: 'none' }], t);
      // the hole travels with the ring (review-animations on the port, 11 Nov: it used to jump ahead while the ring glided)
      d.animate([{ clipPath: hole(prev) }, { clipPath: hole(s._box) }], t);
    } };
  place(true); let raf = 0; const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => place()); };
  addEventListener('scroll', later, { passive: true, capture: true }); addEventListener('resize', later);
  tipSpot.stop = () => { removeEventListener('scroll', later, { capture: true }); removeEventListener('resize', later); cancelAnimationFrame(raf); };
}
if (window.SHEET && !VIEW && !window.SHEET.copy) { let seen = false; try { seen = !!localStorage.getItem('dt-tips'); } catch (_) { seen = true; }
  if (!seen) setTimeout(() => { if (!$('#syncnudge') && !document.querySelector('.modal')) showTips(0); }, 1500); }
// Every dice mention anywhere gets the dice style, whatever painted it (bubbles, drawers, dialogs, roll cards…)
new MutationObserver(ms => { ms.forEach(m => m.addedNodes.forEach(n => {
  if (n.nodeType === 1) decorate(n); else if (n.nodeType === 3 && n.parentElement) decorate(n.parentElement);
})); }).observe(document.body, {childList:true, subtree:true});
