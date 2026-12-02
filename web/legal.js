// /legal (src/legal.html, #565): the side menu of the page's sections on wide screens (home.css .legallayout, which
// borrows Help's .helpside look). A menu link, or an address ending in #section, opens that folded section and brings it
// into view; the section you're reading is lit in the menu. Narrow screens hide the menu: the folded sections are the
// menu there. Smooth scrolling only for a pointer click, never a key or reduced motion (DESIGN.md §3).
(function(){
  const side = document.querySelector('.legalside'); if (!side) return;
  const links = [...side.querySelectorAll('a[href^="#"]')];
  const secs = links.map(a => document.getElementById(a.getAttribute('href').slice(1)));
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  // an address's #part as text; a broken %-escape is taken as it is (as web/help.js, #396)
  const undo = h => { try { return decodeURIComponent(h); } catch (_) { return h; } };
  // opens the section with this id and scrolls to it; false when there is no such section
  function show(id, smooth, focus){
    const d = id && document.getElementById(id); if (!d || d.tagName !== 'DETAILS') return false;
    d.open = true;
    d.scrollIntoView({ block: 'start', behavior: smooth && !calm() ? 'smooth' : 'auto' });
    if (focus) d.querySelector('summary').focus({ preventScroll: true });
    return true;
  }
  side.addEventListener('click', e => {
    const a = e.target.closest('a'); if (!a) return;
    const id = undo(a.getAttribute('href').slice(1));
    if (!show(id, e.detail > 0, true)) return;
    e.preventDefault(); history.replaceState(null, '', '#' + id);
  });
  if (location.hash) show(undo(location.hash.slice(1)), false, false);
  // where you are: the last section whose top has passed a line near the top of the screen
  function spy(){
    const line = 96; let c = -1;
    secs.forEach((s, i) => { if (s && s.getBoundingClientRect().top <= line) c = i; });
    if (c >= 0 && secs[c].getBoundingClientRect().bottom < line) c = -1;
    links.forEach((a, i) => { if (i === c) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current'); });
  }
  let queued = false;
  const soon = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; spy(); }); };
  addEventListener('scroll', soon, { passive: true }); addEventListener('resize', soon);
  secs.forEach(s => s && s.addEventListener('toggle', soon));
  spy();
})();
