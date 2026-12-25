// The Help page's script (/help, src/help.html; reworked for #115, Menno 12 Nov 2026). Without it the page simply
// shows every section, the contents card and a "Back to contents" link under each section. With it:
// 1. Back (#helpback in the top bar): every link to Help opens it in a new tab, so Back closes that tab and you land on
//    the tab you came from (your sheet). When the browser won't close it (Help opened directly, or an installed app
//    opened it in the same window): one step back in history if there is one, else the page it came from, else home.
//    In-page jumps replace the address instead of adding history entries, so Back is always one step.
// 2. Folding: each section's heading becomes a button (aria-expanded) that opens and closes the rest of the section.
//    All start closed; several can be open at once. A search hit or an address with #section or #subheading
//    opens its section and scrolls there. A closed section's text is hidden="until-found", so the browser's own
//    find-in-page still finds it and opens it (beforematch).
// 3. The sticky bar: a big search field, Open all / Close all and, once you're reading, the section and subheading you're
//    in. No row of section chips on top any more (Menno, 1 Dec); on wide screens the sections are a menu down the left
//    instead (Menno, 2 Dec), the one you're in lit.
// 4. Search: live, on the sections' whole text (accents and case ignored, D&D shorthand like hp, ac, init, dc and short
//    rest understood, and map-mode words like vtt, aoe and fow, #309); matching sections stay and open, the rest hide, matches are highlighted (CSS Custom Highlight
//    API, where the browser has it), with a count and a friendly "nothing found" that opens the feedback form. "/"
//    focuses it on a keyboard, Escape clears it.
// 5. A floating "↑ Contents" button, bottom right, once you've scrolled away from the top.
// Motion: a section's text fades in when it opens (DESIGN.md: a fold, 200 ms, ease-out; reduced motion: a 150 ms fade);
// nothing animates on a key press. Loaded by tools/build.js on help.html only.
(() => {
  const lay = document.querySelector('.helplayout'), box = document.getElementById('helpq');
  if (!lay || !box) return;
  const none = document.getElementById('helpnone'), count = document.getElementById('helpcount'), find = box.closest('.helpfind');
  const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; };
  const slug = t => fold(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'part';
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let keyNow = false;   // the last thing was a key press: nothing animates (DESIGN.md §3)
  addEventListener('keydown', () => { keyNow = true; }, true);
  addEventListener('pointerdown', () => { keyNow = false; }, true);

  // ── 1. Back ───────────────────────────────────────────────────────────────────────────────────────────────────
  const back = document.getElementById('helpback');
  if (back) back.addEventListener('click', e => {
    e.preventDefault();
    window.close();   // works for a tab with one page in its history: one opened by a link with target="_blank"
    setTimeout(() => {   // still here: the browser kept the tab open
      let from = null; try { const r = document.referrer && new URL(document.referrer); if (r && r.origin === location.origin && r.pathname !== location.pathname) from = r.href; } catch (_) {}
      if (history.length > 1 && from) history.back();
      else location.href = from || '/';
    }, 150);
  });

  // an icon stays on the line of the word it stands for (#1114): both in one box that doesn't break (web/icons.js has
  // drawn the icons by now; a no-break space doesn't hold a picture)
  lay.querySelectorAll('svg.ic').forEach(i => { const t = i.nextSibling, m = t && t.nodeType === 3 && /^\s\S+/.exec(t.data); if (!m) return;
    const box = el('span', 'helpic'); i.replaceWith(box); box.append(i, m[0]); t.data = t.data.slice(m[0].length); });

  // ── 2. Folding ────────────────────────────────────────────────────────────────────────────────────────────────
  const used = new Set();
  const secs = [...document.querySelectorAll('.helpsec')].map(s => {
    const h2 = s.querySelector('h2'), title = h2.textContent.trim();
    const body = el('div', 'helpbody'); body.id = s.id + '-body';
    [...s.childNodes].filter(n => n !== h2).forEach(n => body.append(n));
    s.append(body);
    const btn = el('button', 'helpsech'); btn.type = 'button'; btn.setAttribute('aria-controls', body.id);
    btn.append(el('span', 'helpsect', title), el('span', 'helpchev')); btn.querySelector('.helpchev').setAttribute('aria-hidden', 'true');
    h2.textContent = ''; h2.append(btn);
    const subs = [...s.querySelectorAll('h3')].map(h => {
      if (!h.id) { let id = s.id + '-' + slug(h.textContent), n = 2; while (used.has(id) || document.getElementById(id)) id = s.id + '-' + slug(h.textContent) + '-' + n++; h.id = id; }
      used.add(h.id); h.tabIndex = -1; return h;
    });
    const x = { s, h2, btn, body, title, subs, text: fold(title + ' ' + body.textContent), open: false };
    btn.addEventListener('click', () => setOpen(x, !x.open, true));
    body.addEventListener('beforematch', () => setOpen(x, true));   // the browser's find-in-page found text in it
    return x;
  });
  // opens or closes one section; fade: animate the text in (a tap, not a key, not for many at once)
  function setOpen(x, open, fade){
    x.open = open; x.s.classList.toggle('shut', !open); x.btn.setAttribute('aria-expanded', String(open));
    if (open) x.body.removeAttribute('hidden'); else x.body.setAttribute('hidden', 'until-found');
    if (open && fade && !keyNow && x.body.animate) x.body.animate(calm() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }],
      { duration: calm() ? 150 : 200, easing: 'cubic-bezier(.23,1,.32,1)' });
    if (ready) { paintAll(); soon(); }
  }
  let ready = false;   // (the bar and the button below are built after this first pass)
  secs.forEach(x => setOpen(x, false));
  // opens what holds an element and brings it into view (a section or a subheading's id)
  function reveal(id, focus){
    const t = id && document.getElementById(id); if (!t) return false;
    const x = secs.find(y => y.s === t || y.s.contains(t)); if (!x) return false;
    if (x.s.hidden) clearSearch();
    if (!x.open) setOpen(x, true);
    requestAnimationFrame(() => { t.scrollIntoView({ block: 'start', behavior: calm() || keyNow ? 'auto' : 'smooth' }); if (focus) (t === x.s ? x.btn : t).focus({ preventScroll: true }); });
    return true;
  }

  // ── 3. The sticky bar ─────────────────────────────────────────────────────────────────────────────────────────
  const bar = el('div', 'helpbar'), top = el('div', 'helpbartop');
  const all = el('button', 'btn helpall'); all.type = 'button';
  find.hidden = false; find.classList.add('inbar');
  top.append(find, all);
  const now = el('p', 'helpnow'); now.setAttribute('aria-live', 'off');
  const nowSec = el('b'), nowSub = el('span'); now.append(el('span', 'sr-only', (lay.dataset.here || '') + ' '), nowSec, nowSub);
  bar.append(top, now);
  lay.prepend(bar);
  // the side menu (wide screens only, home.css): one link per section
  const side = el('nav', 'helpside'); side.setAttribute('aria-label', lay.dataset.label || '');
  secs.forEach(x => { const a = el('a', '', x.title); a.href = '#' + x.s.id; x.link = a; side.append(a); });
  lay.prepend(side);
  const toc = document.getElementById('contents'); if (toc) toc.hidden = true;   // the folded headings do its job
  document.querySelectorAll('.helptop').forEach(a => { a.hidden = true; });   // the floating button does theirs
  function paintAll(){
    const shown = secs.filter(x => !x.s.hidden), openAll = shown.some(x => !x.open);
    all.textContent = openAll ? lay.dataset.open : lay.dataset.close; all.dataset.do = openAll ? 'open' : 'close';
    all.setAttribute('aria-pressed', String(!openAll));
  }
  all.addEventListener('click', () => { const o = all.dataset.do === 'open'; secs.filter(x => !x.s.hidden).forEach(x => setOpen(x, o)); });
  // an address's #part as text; a broken %-escape (a pasted or typed link, #396: URIError) is taken as it is
  const undo = h => { try { return decodeURIComponent(h); } catch (_) { return h; } };
  // a contents link, a "see Sync" link in the text: open there without adding a history entry (Back stays one step)
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="#"]'); if (!a || e.defaultPrevented) return;
    const id = undo(a.getAttribute('href').slice(1));
    if (id === 'feedback') { e.preventDefault(); if (window.openFeedback) window.openFeedback('idea'); return; }
    if (!id || !document.getElementById(id)) return;
    e.preventDefault(); history.replaceState(null, '', '#' + id); reveal(id, true);
  });
  // where you are: the section (and subheading) whose top has passed a line just under the bar; named in the bar
  function spy(){
    // (+48: a jump lands a heading up to ~40 px under the bar, so +24 named the section above it; 2 Dec)
    const line = bar.getBoundingClientRect().bottom + 48, shown = secs.filter(x => !x.s.hidden);
    let c = null, sub = null;
    shown.forEach(x => { if (x.s.getBoundingClientRect().top <= line) c = x; });
    if (c && c.open) c.subs.forEach(h => { if (h.getBoundingClientRect().top <= line) sub = h; });
    if (c && c.s.getBoundingClientRect().bottom < line) c = null;   // past its end, before the next one
    if (bar.getBoundingClientRect().top > (parseFloat(getComputedStyle(bar).top) || 0) + 1) { c = null; sub = null; }   // the bar isn't stuck yet (on a computer it sticks under the header, #1159): you're still at the top
    bar.classList.toggle('reading', !!c);
    secs.forEach(x => { if (x === c) x.link.setAttribute('aria-current', 'location'); else x.link.removeAttribute('aria-current'); });
    nowSec.textContent = c ? c.title.split(':')[0] : '';   // ("Map Mode: a simple VTT…": its name, so the line isn't cut on a phone, #1114)
     nowSub.textContent = sub ? sub.textContent : '';
    // headings scroll in just under the bar as it is once stuck: with its "You're reading" line (6 px above it, 1.3
    // lines tall, home.css), which a jump from the top doesn't show yet (#305: what follows no longer moves when it comes)
    const nowLine = bar.classList.contains('reading') ? 0 : 6 + 1.3 * parseFloat(getComputedStyle(now).fontSize);
    document.documentElement.style.setProperty('--helpbar', Math.round(bar.offsetHeight + nowLine + 12) + 'px');
    up.classList.toggle('on', scrollY > Math.max(400, innerHeight * .8));
  }
  let queued = false;
  function soon(){ if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; spy(); }); }
  addEventListener('scroll', soon, { passive: true }); addEventListener('resize', soon);

  // ── 5. The floating "↑ Contents" button ────────────────────────────────────────────────────────────────────────
  const up = el('button', 'helpup', lay.dataset.up || '↑'); up.type = 'button';
  up.addEventListener('click', () => { scrollTo({ top: 0, behavior: calm() || keyNow ? 'auto' : 'smooth' }); history.replaceState(null, '', location.pathname + location.search);
    const h = document.getElementById('helptitle'); if (h) h.focus({ preventScroll: true }); });
  document.body.append(up);

  // ── 4. Search ─────────────────────────────────────────────────────────────────────────────────────────────────
  // D&D shorthand players type: each word also matches what it stands for (and the other way round)
  const SAME = [['hp', 'hit points', 'hit point'], ['ac', 'armour class', 'armor class', 'armour'], ['init', 'initiative'], ['dc', 'difficulty class', 'save dc'],
    ['short rest', 'rest'], ['long rest', 'rest'], ['temp', 'temporary'], ['thp', 'temporary hit points'], ['adv', 'advantage'], ['dis', 'disadvantage'],
    ['conc', 'concentration'], ['spell slot', 'slots'], ['dm', 'dungeon master'], ['ddb', 'd&d beyond', 'dnd beyond'], ['pc', 'character'], ['npc', 'monster'],
    // map mode (#309): what players call the board and its parts
    ['vtt', 'board', 'battle map', 'map mode'], ['aoe', 'spell area', 'area'], ['fow', 'fog'], ['codm', 'co-dm'], ['tablet', 'central screen']]
    .map(g => g.map(fold));
  // the query as terms (a two-word shorthand like "short rest" stays one term), each with what may stand in for it
  function terms(q){
    let s = ' ' + fold(q).replace(/\s+/g, ' ').trim() + ' '; const out = [];
    SAME.forEach(g => { if (g[0].includes(' ') && s.includes(' ' + g[0] + ' ')) { out.push(g); s = s.replace(' ' + g[0] + ' ', ' '); } });
    s.split(' ').filter(Boolean).forEach(w => { const g = SAME.find(x => x[0] === w || x.slice(1).includes(w)); out.push(g ? [w].concat(g.filter(v => v !== w)) : [w]); });
    return out;
  }
  const hl = window.CSS && CSS.highlights && window.Highlight ? new Highlight() : null;
  if (hl) CSS.highlights.set('helpfound', hl);
  // highlight every place a term's words appear in a section's text (text nodes, accents ignored by position-safe folding)
  function mark(x, words){
    if (!hl) return;
    const w = document.createTreeWalker(x.s, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      const t = fold(n.data); if (t.length !== n.data.length) continue;   // (a letter that folds to two: skip, rather than mark the wrong place)
      words.forEach(v => { let i = t.indexOf(v); while (v && i >= 0) { const r = new Range(); r.setStart(n, i); r.setEnd(n, i + v.length); hl.add(r); i = t.indexOf(v, i + v.length); } });
    }
  }
  let before = null;   // which sections were open before a search began, to put back when it's cleared
  function run(){
    const q = box.value.trim(), ts = q ? terms(q) : [];
    if (hl) hl.clear();
    if (ts.length && !before) before = new Set(secs.filter(x => x.open));
    let shown = 0;
    secs.forEach(x => {
      const hit = ts.every(g => g.some(v => x.text.includes(v)));
      x.s.hidden = !hit; x.link.hidden = !hit;
      if (hit) shown++;
      if (ts.length && hit) { if (!x.open) setOpen(x, true); mark(x, ts.flat().filter(v => x.text.includes(v))); }
    });
    if (!ts.length && before) { secs.forEach(x => { if (x.open !== before.has(x)) setOpen(x, before.has(x)); }); before = null; }
    none.hidden = shown > 0;
    count.textContent = ts.length && shown ? shown + ' ' + count.dataset[shown === 1 ? 'one' : 'many'] : '';
    paintAll(); soon();
  }
  function clearSearch(){ if (!box.value) return; box.value = ''; run(); }
  box.addEventListener('input', run);
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape' && box.value) { e.preventDefault(); clearSearch(); }
    else if (e.key === 'Enter') { e.preventDefault(); const first = secs.find(x => !x.s.hidden); if (first) reveal(first.s.id, true); }
  });
  // "/" focuses the search, from anywhere but a text field (a laptop habit from big sites)
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault(); box.focus(); box.select();
  });

  // an address with #section or #subheading (a "?" on the sheet, a shared link) opens its section
  const fromHash = () => { const id = undo(location.hash.slice(1)); if (id) reveal(id, false); };
  addEventListener('hashchange', fromHash);
  ready = true;
  if (box.value) run();   // a value the browser kept after going back
  if (location.hash) fromHash();
  ready = true; paintAll(); spy();
})();
