// ── §99 Start ──────────────────────────────────────────────────────────────────────────────────────────────
// The last file of the engine: everything above only defines things (and §23 starts asking the server for its
// table, which is async), so here the sheet is drawn and the stores connected, with every section's constants in place.
// (Before 29 Oct this lived at the end of §21, before §22/§23 had run: it only worked because SR was a var.)
// ── Start ──────────────────────────────────────────────────────────────────────────────────────────────────
// ☰ → Roll animations (§6b): slow keeps the old number reveal (the CSS, under body.longrolls)
document.body.classList.toggle('longrolls', rollSpeed() === 'slow');
// Every drawer repaint re-checks whether it needs the "scroll for more" strip: the three paint functions are
// replaced on window with wrappers that call markScroll (§18c) after them; done before render() so the first paint
// is wrapped too. A box the paint left hidden (each one sets its own hidden) is only marked closed, so its next
// opening settles first: every render() paints the closed rest box, and markScroll on that brand-new box read
// document.fonts.ready (a forced layout of the whole fresh page), polled the page's animations and added two more
// window listeners each time (#89: ~60 ms of a 380 ms render at 4x CPU).
[['paintMenu','#menubox'], ['paintRollBox','#rollbox'], ['paintRest','#restbox']].forEach(([fn, sel]) => {
  const orig = window[fn]; window[fn] = function(){ const r = orig.apply(this, arguments), b = $(sel);
    if (b && b.hidden) b._open = false; else markScroll(b); return r; };
});
// after a sync of some parts: the tracker takes D&D Beyond's values for what came in (§21), before the first paint
syncPartApply();
// settings that follow the player (#630, §3 S.pref): every section is in place now, so the look, sounds and dice
// sets take this character's settings, and this device's values fill the ones it has none for (untimed). A look or
// dice set picked from here on goes into the record too (web/sw-register.js Skin).
PREF_READY = true; prefApply(); prefPull(true);
if (window.Skin && window.Skin.who) ['set', 'setDice', 'asked'].forEach(k => { const f = window.Skin[k]; if (typeof f === 'function') window.Skin[k] = function(){ const r = f.apply(this, arguments); prefPull(); return r; }; });
// draw the sheet, then connect the tracker and notes store (§17)
render();
unitWatch(); unitPass();   // feet and pounds, when chosen (§3b)
bootStore();
// web app: what changed after a sync, else (at most hourly) whether D&D Beyond has a newer version
if (!VIEW) { syncChangedCard(); if (!$('#syncnudge')) setTimeout(syncCheck, 2500); }
// which display settings this device uses, anonymously, at most weekly (§98; web app only, off with "Count my visits")
if (!VIEW) setTimeout(sendPrefStats, 20000);
// First-time tips, in parts (web app, your own sheet or a try-out sheet; #82). Each part is a few short pointers in a card
// at the bottom, shown the first time the player meets that part of the sheet:
//   1 Your sheet: the first time this device opens a sheet (tiles, the Core stats drawer, rolling, ☰ → Sync and its
//     sections);
//   2 Arrange it: the first time the player changes tab (the tab bar, ↕ Sections, the skills and Quick roll sorts,
//     dragging attack cards);
//   3 At the table: the first time a sheet opens at a table (§23: shared rolls, Roll to, the table's rolls).
// Each tip outlines what it talks about (the spotlight below), or shows on its own when that isn't on screen. Next steps
// through; the last step ends that part for good on this device, "Skip tips" all of them (#1326). Seen parts are the digits in dt-tips
// ("1" from before the parts existed still means part 1 was seen). ☰ → Help → Tips plays any part again (§18).
// Not on a shared sheet (read-only) or a copy. Nothing blocks the sheet meanwhile.
// (The Core stats, sort and Sync-sections steps came with #96, once #77, #79, #80 and #95 had landed.)
// (var and function declarations, not const: the menu (§18) can be drawn before this section has run)
var TIP_PARTS = {
  1: ['{{plain:sheet.tips.p1}}', [['{{plain:sheet.tips.t1title}}', '{{sheet.tips.t1}}', '#vitals'], ['{{plain:sheet.tips.c1title}}', '{{sheet.tips.c1}}', '[data-act="statsmenu"]'],
    ['{{plain:sheet.tips.t2title}}', '{{sheet.tips.t2}}', '[data-hit]|[data-act="rollflow"]'],
    ['{{plain:sheet.tips.t3title}}', '{{sheet.tips.t3}}', '[data-act="menu"]']]],
  2: ['{{plain:sheet.tips.p2}}', [['{{plain:sheet.tips.a1title}}', '{{sheet.tips.a1}}', '#tabs'], ['{{plain:sheet.tips.a2title}}', '{{sheet.tips.a2}}', '#jumpbtn'],
    ['{{plain:sheet.tips.s1title}}', '{{sheet.tips.s1}}', '.sksort|#rollbtn'], ['{{plain:sheet.tips.a3title}}', '{{sheet.tips.a3}}', '.atklist > .atkdrag']]],
  3: ['{{plain:sheet.tips.p3}}', [['{{plain:sheet.tips.b1title}}', '{{sheet.tips.b1}}', ''], ['{{plain:sheet.tips.b2title}}', '{{sheet.tips.b2}}', '#rollbtn'],
    ['{{plain:sheet.tips.b3title}}', '{{sheet.tips.b3}}', '[data-tab="notes"]']]]
};
// may this sheet show tips at all; which parts this device has seen; mark one seen
function tipsOk(){ return !!(!VIEW && !window.SHEET.copy); }
function tipsSeen(){ try { return localStorage.getItem('dt-tips') || ''; } catch (_) { return '123'; } }
function tipsMark(n){ try { const s = tipsSeen(); if (!s.includes(n)) localStorage.setItem('dt-tips', s + n); } catch (_) {} }
var tipPart = 0;   // the part on screen (0: none)
var tipWaiting = new Set();   // parts met while another part or a window was showing
// The player meets part n: show it once (after part 1, and when nothing else is up), else keep it for later.
function tipsMeet(n){
  if (!tipsOk() || tipsSeen().includes(String(n))) return;
  if (tipPart || tipsFight() || !$('#dock').hidden || (n > 1 && !tipsSeen().includes('1')) || $('#syncnudge') || document.querySelector('.modal') || (typeof menuOpen !== 'undefined' && menuOpen)) { tipWaiting.add(n); return; }
  tipWaiting.delete(n); showTips(n, tipAt[n] || 0);
}
// (An open roll card counts as a window: closeRoll, §4, brings the tip back.)
// During a fight the tips wait (#1029: a card lay over skills and notes mid-turn), and a card that's up steps aside for a
// fight or the menu, to come back at the same step. A replay (☰ → Tips) was asked for: only the menu closes it.
function tipsFight(){ return !!(typeof TR !== 'undefined' && TR && TR.turns); }
var tipAt = {};   // part → the step it stepped aside at
function tipsAside(menu){
  const box = $('#tips'); if (!box || !tipPart || (box.dataset.replay && !menu)) return;
  if (!box.dataset.replay) { tipWaiting.add(tipPart); tipAt[tipPart] = +box.dataset.step || 0; }
  tipPart = 0; box.remove(); document.querySelectorAll('.tiptarget').forEach(x => x.classList.remove('tiptarget')); tipSpot(null);
}
function tipsBack(){ const n = [...tipWaiting].filter(x => !tipsSeen().includes(String(x))).sort()[0]; if (n) setTimeout(() => { tipsMeet(n); document.body.classList.remove('tipsoon'); }, 900); }
// Part n, step i (i past the last step ends the part). replay: from ☰ → Tips (no waiting part follows it).
function showTips(n, i, replay){
  let box = $('#tips'); const [, steps] = TIP_PARTS[n];
  const off = () => { document.querySelectorAll('.tiptarget').forEach(x => x.classList.remove('tiptarget')); tipSpot(null); };
  if (i >= steps.length) { off(); if (box) box.remove(); tipsMark(String(n)); tipPart = 0;
    // a part met meanwhile comes a little later, so the two don't run together
    if (!replay) { const next = [...tipWaiting].sort()[0]; if (next) setTimeout(() => tipsMeet(next), 900); } return; }
  tipPart = n;
  if (!box) { box = document.createElement('section'); box.id = 'tips'; box.className = 'tipcard'; enterPre(box); document.body.appendChild(box); enterGo(box); }
  box.setAttribute('aria-label', TIP_PARTS[n][0]); box.dataset.part = n; box.dataset.step = i; box.dataset.replay = replay ? '1' : '';
  const [t, body, target] = steps[i], last = i === steps.length - 1;
  box.innerHTML = '<div class="tiphead"><b>' + esc(t) + '</b><span class="small muted">' + (i + 1) + ' {{sheet.tips.of}} ' + steps.length + '</span></div><p>' + body + '</p>'
    + '<div class="tipfoot"><button type="button" class="linkbtn small" data-tip="end">{{sheet.tips.skip}}</button><button type="button" class="btn primary" data-tip="' + (i + 1) + '">' + (last ? '{{sheet.tips.done}}' : '{{sheet.tips.next}} →') + '</button></div>';
  // the first of its targets that's on screen now (an Attack button; a sheet without weapons: the Roll tile). A target
  // on another tab, or hidden (↕ Sections with one section), leaves the tip on its own, without the spotlight.
  // (the ring stays between steps so it can glide to the next target, tipSpot; it goes only when a step has no target)
  document.querySelectorAll('.tiptarget').forEach(x => x.classList.remove('tiptarget'));
  const el = target ? target.split('|').map(q => [...document.querySelectorAll(q)].find(x => !x.hidden && x.getClientRects().length && x.getBoundingClientRect().width)).find(Boolean) : null;
  if (el) { el.classList.add('tiptarget'); try { el.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' }); } catch (_) {} tipSpot(el); } else tipSpot(null);
  // a target low on the screen (↕ Sections, where it floats at the bottom) would sit under the card: the card moves to the top
  // for that step (no glide: it fades in again there, like a new card)
  const low = !!el && getComputedStyle(el).position === 'fixed' && el.getBoundingClientRect().top > innerHeight / 2;
  if (low !== box.classList.contains('attop')) { box.classList.toggle('attop', low); if (box.animate && !keyNow) box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' }); }
  box.querySelectorAll('[data-tip]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.tip === 'end') { Object.keys(TIP_PARTS).forEach(tipsMark); tipWaiting.clear(); }
    showTips(n, b.dataset.tip === 'end' ? steps.length : +b.dataset.tip, replay); }));
}
// ☰ → Help → Tips → a part: close the menu and play it from the start (even if seen)
function tipsReplay(n){ if (!TIP_PARTS[n]) return; if (typeof menuOpen !== 'undefined' && menuOpen) toggleMenu(); const b = $('#tips'); if (b) b.remove();
  setTimeout(() => showTips(n, 0, true), 250); }
// The spotlight (Menno, 8 Nov: the outlined button alone wasn't clear): the rest of the screen dims and only what the
// tip talks about stays lit, with a brass ring. Two fixed layers: #tipdim covers the screen with a hole cut out
// (clip-path, even-odd), #tipspot is the ring around the hole. (A box with a huge shadow as the dim layer didn't paint
// on the web sheet.) Both ignore taps (pointer-events:none), so the sheet still works under them, as the tips promise.
// They follow the target while the page scrolls or resizes; tipSpot(null) removes them.
function tipSpot(el){
  let s = $('#tipspot'), d = $('#tipdim'); if (tipSpot.stop) { tipSpot.stop(); tipSpot.stop = null; }
  if (!el) { if (s) s.remove(); if (d) d.remove();   // a tip about a tab scrolled the tab bar to it: back to the open one, also mid-scroll (#1326)
    const n = $('#tabs'); if (n) n.scrollTo({ left: n.scrollLeft, behavior: 'instant' }); return tabIntoView(); }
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
// part 1 on the first sheet this device opens; parts 2 and 3 come from tipsMeet calls (§15 a tab change, §23 a table)
// (until then body.tipsoon holds back the card about joining a table: it showed for a second, then the tips took its place
// under the player's thumb, #1216)
if (tipsOk()) { document.body.classList.toggle('tipsoon', !tipsSeen().includes('1')); setTimeout(() => { tipsMeet(1); if ($('#dock').hidden) document.body.classList.remove('tipsoon'); }, 1500); }   // (a roll card open: tipsBack drops it)
// Every dice mention anywhere gets the dice style, whatever painted it (bubbles, drawers, dialogs, roll cards…): §16 textObs
if (textObs) textObs.observe(document.body, {childList:true, subtree:true});
