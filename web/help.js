// The Help page's script (/help.html, src/help.html), two parts:
// 1. Search: type a word ("sync", "verify", "d100") and only the sections that mention it stay, with the contents list
//    and the topic menu narrowed to match; empty shows everything again. Plain text matching on what the page already
//    shows (no index to keep up to date), accents and case ignored.
// 2. The sticky topic menu (#81): built from the sections' own headings, so it never goes out of date. On wide screens
//    (1120 px+) a side list that stays put; on phones a bar at the top naming the topic you're in, opening a drop-down
//    of every topic. The topic in view is highlighted, with its subheadings listed under it.
// Without this script the page simply shows every section and the contents card. Loaded by tools/build.js on help.html only.
(() => {
  const box = document.getElementById('helpq'), none = document.getElementById('helpnone'), count = document.getElementById('helpcount');
  if (!box) return;
  const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const secs = [...document.querySelectorAll('.helpsec')].map(s => ({ s, text: fold(s.textContent),
    toc: document.querySelector('.helptoc a[href="#' + s.id + '"]') }));
  box.closest('.helpfind').hidden = false;   // shown only when the script runs

  // ── The topic menu ──────────────────────────────────────────────────────────────────────────────────────────
  const lay = document.querySelector('.helplayout'), wide = matchMedia('(min-width:1120px)');
  let nav = null, btn = null, list = null, now = null, cur = null, curSub = null;
  if (lay) {
    const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; };
    const slug = t => fold(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'part';
    nav = el('nav', 'helpnav'); nav.setAttribute('aria-label', lay.dataset.label || '');
    btn = el('button', 'helpnavbtn'); btn.type = 'button'; btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'helpnavlist');
    const txt = el('span', 'helpnavtext'); now = el('span', 'helpnavnow');
    txt.append(el('span', 'helpnavhere', lay.dataset.here || ''), now); btn.append(txt, el('span', 'helpnavchev'));
    list = el('div', 'helpnavlist'); list.id = 'helpnavlist';
    const ol = el('ol'); list.append(ol);
    const used = new Set(secs.map(x => x.s.id));
    secs.forEach(x => {
      const h2 = x.s.querySelector('h2'), li = el('li'), a = el('a', '', h2 ? h2.textContent : x.s.id);
      a.href = '#' + x.s.id; li.append(a); x.nav = li; x.link = a; x.subs = [];
      const h3s = [...x.s.querySelectorAll('h3')];
      if (h3s.length) {
        const sub = el('ol', 'helpnavsub');
        h3s.forEach(h => {
          if (!h.id) { let id = x.s.id + '-' + slug(h.textContent), n = 2; while (used.has(id) || document.getElementById(id)) id = x.s.id + '-' + slug(h.textContent) + '-' + n++; h.id = id; }
          used.add(h.id); h.tabIndex = -1;
          const sl = el('li'), sa = el('a', '', h.textContent); sa.href = '#' + h.id; sl.append(sa); sub.append(sl); x.subs.push({ h, a: sa });
        });
        li.append(sub);
      }
      ol.append(li);
    });
    nav.append(btn, list); lay.prepend(nav); lay.classList.add('withnav');
    now.textContent = document.getElementById('contents-h')?.textContent || '';
  }
  const setOpen = (open, focusBtn) => {
    if (!nav) return;
    nav.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open));
    if (open) keepInView(); else if (focusBtn) btn.focus();
  };
  // Scrolls the menu's own list (not the page) so the highlighted line is in sight.
  const keepInView = () => {
    const a = list && list.querySelector('[aria-current]'); if (!a || list.scrollHeight <= list.clientHeight) return;
    const top = a.offsetTop, bot = top + a.offsetHeight;
    if (top < list.scrollTop + 8) list.scrollTop = top - 8;
    else if (bot > list.scrollTop + list.clientHeight - 8) list.scrollTop = bot - list.clientHeight + 8;
  };
  // Which topic (and subheading) is in view: the last one whose top has passed a line just under the sticky bar.
  const spy = () => {
    if (!nav) return;
    const line = (wide.matches ? 0 : nav.getBoundingClientRect().bottom) + 96;
    const shown = secs.filter(x => !x.s.hidden);
    let c = null, sub = null;
    shown.forEach(x => { if (x.s.getBoundingClientRect().top <= line) c = x; });
    const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    if (atEnd && shown.length && scrollY > 0) { c = shown[shown.length - 1]; }
    if (c) c.subs.forEach(y => { if (y.h.getBoundingClientRect().top <= line) sub = y; });
    if (c === cur && sub === curSub) return;
    if (cur) { cur.nav.classList.remove('on'); cur.link.removeAttribute('aria-current'); }
    if (curSub) curSub.a.removeAttribute('aria-current');
    cur = c; curSub = sub;
    if (cur) { cur.nav.classList.add('on'); (sub ? sub.a : cur.link).setAttribute('aria-current', 'location'); }
    now.textContent = cur ? cur.link.textContent : (document.getElementById('contents-h')?.textContent || '');
    keepInView();
  };
  if (nav) {
    let queued = false;
    const soon = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; spy(); }); };
    addEventListener('scroll', soon, { passive: true }); addEventListener('resize', soon);
    wide.addEventListener('change', () => { setOpen(false); soon(); });
    btn.addEventListener('click', () => setOpen(!nav.classList.contains('open')));
    // a topic picked on a phone: close the drop-down, and move the keyboard there too
    list.addEventListener('click', e => {
      const a = e.target.closest('a'); if (!a) return;
      setOpen(false);
      const t = document.getElementById(a.hash.slice(1));
      if (t) requestAnimationFrame(() => t.focus({ preventScroll: true }));
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) setOpen(false, true); });
    document.addEventListener('pointerdown', e => { if (nav.classList.contains('open') && !nav.contains(e.target)) setOpen(false); });
    nav.addEventListener('focusout', e => { if (nav.classList.contains('open') && e.relatedTarget && !nav.contains(e.relatedTarget)) setOpen(false); });
    spy();
  }

  // ── Search ──────────────────────────────────────────────────────────────────────────────────────────────────
  const run = () => {
    const words = fold(box.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    secs.forEach(x => { const hit = words.every(w => x.text.includes(w)); x.s.hidden = !hit; if (x.toc) x.toc.parentElement.hidden = !hit; if (x.nav) x.nav.hidden = !hit; if (hit) shown++; });
    none.hidden = shown > 0;
    count.textContent = words.length ? shown + ' ' + count.dataset[shown === 1 ? 'one' : 'many'] : '';
    spy();
  };
  box.addEventListener('input', run);
  // Enter: jump to the first section that matches
  box.addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault();
    const first = secs.find(x => !x.s.hidden); if (first) { first.s.scrollIntoView({ block: 'start' }); first.s.focus({ preventScroll: true }); } });
  if (box.value) run();   // a value the browser kept after going back
})();
