// Web app: the board's bottom bar shows when it scrolls (#370; Menno, 27 Nov: "fade and arrows"). The DM's bar is about
// 1,590 px of buttons in a bar no wider than the window, and it hides its scrollbar, so at 1280 px Fog, Scenes, Stickers
// and Lock sat past the right edge with nothing to say so. Now the end where more buttons are hidden fades out and holds
// a round ‹ or › button that scrolls the bar by most of its width; a mouse user sees there is more, a phone user can
// still swipe. Like the sheet's tab strip (src/app.css .tabwrap, src/engine/15-tabs.js tabEdges).
// How: the two ends are separate elements laid over the bar's ends (fixed, lined up with its box), not children of
// #bbar, because the board's other parts add their own buttons to the bar later (web/board-draw.js, board-handouts.js,
// board-scenes.js) and an arrow inside would end up mid-bar. They follow the bar's size (a ResizeObserver: buttons shown
// or hidden, the DM's tools appearing, the window resized) and its scroll. Arrows are for the pointer only: hidden from
// screen readers and skipped by Tab (keyboard focus already scrolls the focused button into view; .bbar's
// scroll-padding keeps it clear of the fade). When the bar reaches an end, that end's arrow goes, but swallows clicks
// for half a second, so a quick double tap on › doesn't press the button that slid under the pointer. Looks: web/board.css "Bottom bar: the ends when it scrolls".
(() => {
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function mount(bar){
    if (bar.dataset.edges) return; bar.dataset.edges = '1';
    const end = side => {
      const el = document.createElement('div'); el.className = 'bbedge ' + side; el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<button type="button" class="bbarrow" tabindex="-1">' + (side === 'l' ? '‹' : '›') + '</button>';
      el.firstChild.addEventListener('click', () => el.classList.contains('on') && bar.scrollBy({ left: (side === 'l' ? -1 : 1) * Math.max(120, bar.clientWidth * 0.6), behavior: reduce() ? 'auto' : 'smooth' }));
      bar.after(el); return el;
    };
    const L = end('l'), R = end('r');
    let raf = 0;
    // An arrow that just went (the bar reached its end) keeps catching clicks for half a second, doing nothing: the last
    // › tap brings Lock (or Fit, with ‹) under the pointer, and a quick second click would otherwise press it.
    const show = (el, on) => { if (el.classList.contains('on') === on) return; el.classList.toggle('on', on);
      clearTimeout(el.guardT); el.classList.toggle('guard', !on); if (!on) el.guardT = setTimeout(() => el.classList.remove('guard'), 500); };
    const place = () => { raf = 0;
      const r = bar.getBoundingClientRect(), shown = r.width > 0 && r.height > 0 && getComputedStyle(bar).visibility !== 'hidden';
      const max = bar.scrollWidth - bar.clientWidth, more = shown && max > 1;
      for (const el of [L, R]) { el.style.top = r.top + 'px'; el.style.height = r.height + 'px'; }
      L.style.left = r.left + 'px'; R.style.left = (r.right - R.offsetWidth) + 'px';
      show(L, more && bar.scrollLeft > 4); show(R, more && bar.scrollLeft < max - 4);
    };
    const soon = () => { if (!raf) raf = requestAnimationFrame(place); };
    bar.addEventListener('scroll', soon, { passive: true });
    addEventListener('resize', soon);
    if (window.ResizeObserver) { const ro = new ResizeObserver(soon); ro.observe(bar);
      // the bar's width is capped at the window, so a button shown or hidden changes only what it holds: watch them too
      const watchKids = () => { for (const k of bar.querySelectorAll('.bb, .bdm, .bmode')) ro.observe(k); };
      watchKids(); new MutationObserver(() => { watchKids(); soon(); }).observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }
    // body.dm (the DM's tools) and the spectator's look are set by class on <body>
    new MutationObserver(soon).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    soon();
  }
  const find = () => { const bar = document.getElementById('bbar'); if (bar) { mount(bar); return true; } return false; };
  if (!find()) { const mo = new MutationObserver(() => { if (find()) mo.disconnect(); }); mo.observe(document.body, { childList: true, subtree: true }); }
})();
