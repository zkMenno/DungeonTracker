// Mouse-hover descriptions on every page (the sheets too, #535): the front page and home (index.html), the DM screen, Site admin,
// Help, Privacy & terms, the 404 page and the after-sign-in page. With a mouse (Menno, 8 Nov: "none of the buttons have
// a description"), any button, link or fold-out whose name isn't already its visible text (an icon-only ✕, ☰, 🐞, a
// "−" / "+" stepper) gets a small description after a short pause: its aria-label (what a screen reader says), else
// data-tip, else its title. The native title is held back while ours shows, so the two never stack. Only on devices
// that hover with a fine pointer (a mouse or trackpad); touch screens never see it. Plain text only (textContent).
// Goes on a scroll, a click, a key or the pointer leaving.
// The one source (#535): the sheet pages load it too (tools/build.js head()); the engine's own copy, kept for the retired
// claude.ai sheets, is gone. Its look: #hovertip in web/home.css, and src/app.css on the sheets.
(() => {
  if (!window.matchMedia || !matchMedia('(hover:hover) and (pointer:fine)').matches) return;
  let tip = null, on = null, timer = 0, held = null;
  const clean = t => String(t || '').replace(/\s+/g, ' ').trim();
  // the description, or '' when the control already says it in its own visible text ("Sign in" with aria-label "Sign in")
  const textOf = el => { const v = clean(el.getAttribute('aria-label') || el.dataset.tip || el.getAttribute('title')); if (!v) return '';
    // (data-tip-side: the sharing menu's boxes hold the same words for phones, hidden with a mouse, so their tip always shows)
    const shown = clean(el.textContent); return shown && !el.hasAttribute('data-tip-side') && (shown === v || shown.toLowerCase().includes(v.toLowerCase())) ? '' : v; };
  const hide = () => { clearTimeout(timer); if (tip) tip.hidden = true; if (on && held != null) on.setAttribute('title', held); held = null; on = null; };
  // above the control (below it when there's no room), kept 8 px inside the window
  const show = el => { const t = textOf(el); if (!t) return;
    if (!tip) { tip = document.createElement('div'); tip.id = 'hovertip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
    if (el.hasAttribute('title')) { held = el.getAttribute('title'); el.removeAttribute('title'); }
    tip.textContent = t; tip.hidden = false; const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    // data-tip-side: beside the control, left of it (right when there's no room), for rows in a menu where a tip
    // above would cover the next choice (the sharing menu, web/index.js, #548); else above it (below when no room)
    const side = el.hasAttribute('data-tip-side'), x = side ? (r.left - w - 8 >= 8 ? r.left - w - 8 : Math.min(innerWidth - w - 8, r.right + 8))
      : Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const y = side ? Math.max(8, Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2)) : r.top - h - 8 >= 8 ? r.top - h - 8 : r.bottom + 8;
    tip.style.left = x + 'px'; tip.style.top = y + 'px'; };
  // the front page's dice-set swatches (.sw) have a bubble of their own (web/home-anim.js)
  document.addEventListener('mouseover', e => { const el = e.target.closest && e.target.closest('button,a[href],summary,[role="button"]');
    if (el === on) return; hide(); if (!el || (el.disabled && !el.title) || el.matches('.sw')) return; on = el; timer = setTimeout(() => { if (on === el) show(el); }, 450); });
  document.addEventListener('mouseout', e => { if (on && (!e.relatedTarget || !on.contains(e.relatedTarget))) hide(); });
  ['scroll', 'pointerdown', 'keydown'].forEach(k => addEventListener(k, hide, { capture: true, passive: true }));
})();
