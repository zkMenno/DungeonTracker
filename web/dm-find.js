// DM Tools' find box (31 Dec; the project doc claude/feel-fast-2026-12-31.md, card 19): Ctrl+K (⌘K on a Mac) or the Find
// button opens it on any tab, type a few letters, Enter goes there. Why: a DM on a laptop in the middle of a fight reached
// an NPC, another tab or another campaign through three clicks.
// It only goes to places this DM may see and presses buttons that are on the page already (dm.js findList makes the list
// each time it opens), so it can do nothing the page can't. No animation: it opens on a key (DESIGN.md §3).
// Loaded by dm.js at the first use: window.DMFind.open(list), list: [{t: the words shown, k: what kind of thing, run()}].
// A second Ctrl+K closes it, as Escape does (window.popup, web/sw-register.js: Tab stays inside, the focus goes back).
// Styles: web/dm.css (.dmfind). Texts: src/text/home.json "dm.find". Test: tools/test/web/e2e-quickopen.js.
(() => {
  let shut = null;
  const plain = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // every word typed must be in it; a name that starts with what was typed comes first, then the list's own order
  function hits(list, q) {
    const words = plain(q).split(/\s+/).filter(Boolean); if (!words.length) return list;
    const at = x => plain(x.t).startsWith(words.join(' ')) ? 0 : plain(x.t).split(/\s+/).some(w => w.startsWith(words[0])) ? 1 : 2;
    return list.filter(x => words.every(w => plain(x.t + ' ' + x.k).includes(w))).map((x, i) => [at(x), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  }
  function open(list) {
    if (shut) return shut();
    const el = document.createElement('div'); el.className = 'dmfind';
    el.innerHTML = '<div class="dmfindbox" role="dialog" aria-modal="true" aria-label="{{attr:home.dm.find.title}}">'
      + '<input id="dmfindq" type="text" role="combobox" aria-expanded="true" aria-controls="dmfindl" aria-autocomplete="list" aria-label="{{attr:home.dm.find.title}}" placeholder="{{attr:home.dm.find.hint}}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" maxlength="60">'
      + '<ul id="dmfindl" role="listbox" aria-label="{{attr:home.dm.find.results}}"></ul><p class="muted" id="dmfindno" role="status"></p></div>';
    const inp = el.querySelector('input'), ul = el.querySelector('ul'), no = el.querySelector('p');
    let now = [], on = 0;
    const mark = () => { [...ul.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === on))); const li = ul.children[on];
      if (li) { inp.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); } else inp.removeAttribute('aria-activedescendant'); };
    const draw = () => { now = hits(list, inp.value); on = 0;
      ul.replaceChildren(...now.map((x, i) => { const li = document.createElement('li'), t = document.createElement('span'), k = document.createElement('span');
        li.id = 'dmfind' + i; li.setAttribute('role', 'option'); t.textContent = x.t; k.textContent = x.k; k.className = 'small muted'; li.append(t, k); return li; }));
      no.textContent = now.length ? '' : '{{plain:home.dm.find.none}}'; mark(); };
    const go = i => { const x = now[i]; if (!x) return; shut(); x.run(); };
    inp.addEventListener('input', draw);
    inp.addEventListener('keydown', e => {
      if (e.isComposing) return;
      const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (d && now.length) { e.preventDefault(); on = (on + d + now.length) % now.length; mark(); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(on); }
    });
    ul.addEventListener('mousedown', e => e.preventDefault());   // (the focus stays in the box)
    ul.addEventListener('click', e => { const li = e.target.closest('li'); if (li) go([...ul.children].indexOf(li)); });
    el.addEventListener('click', e => { if (e.target === el) shut(); });
    shut = window.popup(el, () => { shut = null; el.remove(); });
    draw(); inp.focus();
  }
  window.DMFind = { open };
})();
