// Web app: the board's left rail (#538 job 1; Menno, 1 Dec: "like D&D Beyond's VTT"; spec: project doc
// claude/map-mode-rework-spec.md). Before, 19 tools sat in one flat bottom bar that scrolled sideways at 1024–1440 px
// (#370's ‹ › ends) and panels opened left or right with no fixed place to look. Now #bbar is a vertical rail on the
// left with one button per group: View, Mark (the board-draw.js Marks button itself, whose tools row is its flyout),
// Build the map and Table. A tap opens the group's flyout beside the rail; picking a tool closes it again.
// How: the board's other parts still add their buttons to #bbar (web/board-draw.js, board-walls.js, board-handouts.js,
// board-scenes.js, board-minis.js), so this file watches the rail and moves every loose `.bb` into its group's flyout,
// in the spec's order. A button that was in `.bdm` (the DM's tools) gets `.bdmo`, which CSS shows only to the DM and
// the central screen, as before. A group with no tool to show (a player's Build) hides. Ids and data hooks stay, so
// the tests and the click handlers still find every button (tests open the group first: watch.tool).
// Also here, for every tool panel at once: one panel at a time (opening one presses the others' buttons off), Escape
// closes the open flyout, else the open panels; a tap on the map closes the flyout and the list panels (Handouts,
// Scenes, the tablet link, Join), not the tool panels whose tool works on the map. Looks: web/board.css "Left rail".
// And the board's right-click and long-press menu (#538 job 2), window.BoardMenu: shown here, filled by web/board.js;
// and the panels' "?" (#866), window.BoardHelp.
(() => {
  // [group, icon, short label, long label]; Mark has no flyout of its own (#bdrawbtn is its button)
  const GROUPS = [['view', '👁️', '{{board.rail.view}}', '{{attr:board.rail.view}}'], ['mark'], ['build', '🧱', '{{board.rail.build}}', '{{attr:board.rail.buildLong}}'],
    ['table', '🎲', '{{board.rail.table}}', '{{attr:board.rail.table}}']];
  // each tool's group and place in it (by id, else by data-act); anything new lands at the end of Table
  const ORDER = { view: ['fit', 'all', 'bgoto', 'bfollow', 'bminibtn'], build: ['bmapsbtn', 'bgridbtn', 'bwallbtn', 'bcoverbtn', 'bfogbtn', 'bskbtn'],
    table: ['btabbtn', 'bjoinbtn', 'bhobtn', 'bscbtn', 'block', 'blightbtn'] };
  const key = b => b.id || b.dataset.act || '';
  const groupOf = b => Object.keys(ORDER).find(g => ORDER[g].includes(key(b))) || 'table';
  const rank = b => { const g = ORDER[groupOf(b)], i = g.indexOf(key(b)); return i < 0 ? 99 : i; };
  // the buttons whose tool opens a panel or a tools row (pressed = open), and those of them a map tap closes
  const PANELS = ['bmapsbtn', 'bgridbtn', 'bcoverbtn', 'bfogbtn', 'btabbtn', 'bjoinbtn', 'bhobtn', 'bscbtn', 'bskbtn', 'bwallbtn', 'blightbtn', 'bdrawbtn'];
  const LISTS = ['btabbtn', 'bjoinbtn', 'bhobtn', 'bscbtn'];
  const pressed = ids => ids.map(id => document.getElementById(id)).filter(b => b && b.getAttribute('aria-pressed') === 'true');
  const typing = t => /^(INPUT|TEXTAREA|SELECT)$/.test((t && t.tagName) || '') || (t && t.isContentEditable);

  function mount(bar) {
    if (bar.dataset.rail) return; bar.dataset.rail = '1';
    bar.classList.add('brail');   // (no aria-orientation: not allowed on a <nav>, e2e-a11ypages' axe)
    const groups = {};
    for (const [g, icon, short, long] of GROUPS) {
      const box = document.createElement('div'); box.className = 'brg'; box.dataset.g = g; groups[g] = box;
      if (g !== 'mark') box.innerHTML = '<button type="button" class="brgb" aria-expanded="false" aria-controls="bfly-' + g + '" aria-label="' + long + '" title="' + long + '">'
        + '<span class="brgi" aria-hidden="true">' + icon + '</span><span class="brgl">' + short + '</span></button>'
        + '<div class="bfly" id="bfly-' + g + '" role="group" aria-label="' + long + '" hidden><p class="bflyh" aria-hidden="true">' + long + '</p></div>';
    }
    bar.prepend(...GROUPS.map(x => groups[x[0]]));
    const pen = bar.querySelector('.bdm'); if (pen) bar.appendChild(pen);   // the DM's buttons arrive here (board-scenes.js): moved on at once
    let busy = false;
    // only when it changes: setting `hidden` again is still a mutation, and this runs from a MutationObserver
    const hide = (el, h) => { if (el.hidden !== h) el.hidden = h; };
    const place = () => {
      if (busy) return; busy = true;
      for (const b of bar.querySelectorAll('.bb')) {
        if (b.id === 'bdrawbtn') { if (b.parentElement !== groups.mark) { b.classList.add('brgb', 'brmark'); groups.mark.appendChild(b); } continue; }
        if (b.parentElement && b.parentElement.classList.contains('bfly')) continue;
        if (b.closest('.bdm')) b.classList.add('bdmo');
        const fly = groups[groupOf(b)].querySelector('.bfly'), r = rank(b);
        const after = [...fly.querySelectorAll(':scope > .bb')].find(x => rank(x) > r);
        fly.insertBefore(b, after || null);
      }
      // a group shows while it holds a tool this person can use; its button is marked while one of its panels is open (not for
      // a setting that stays on, #1076: Follow me marked View all night on a phone)
      for (const g of ['view', 'build', 'table']) {
        const tools = [...groups[g].querySelectorAll('.bfly > .bb')].filter(b => !b.hidden && getComputedStyle(b).display !== 'none');
        hide(groups[g], !tools.length);
        groups[g].querySelector('.brgb').classList.toggle('on', tools.some(b => PANELS.includes(b.id) && b.getAttribute('aria-pressed') === 'true'));
      }
      hide(groups.mark, !groups.mark.querySelector('.bb:not([hidden])'));
      const has = pressed(PANELS).length > 0; if (hadPanel && !has) settle(); hadPanel = has;
      editPaint();
      busy = false;
    };
    // Edit map (#538 job 3): on while one of Build's tools is open. Top right then shows "Editing the map" and Done;
    // Done, or IDLE without a press or a key (DT_EDIT_IDLE: a test's shorter time), closes those tools: back to Play,
    // where web/board.js keeps the DM's stray drags off the map layer.
    const BUILD = ORDER.build, IDLE = () => +window.DT_EDIT_IDLE || 120000;
    let editOn = false, idle = 0;
    const done = () => { clearTimeout(idle); for (const b of pressed(BUILD)) b.click(); };
    const wake = () => { clearTimeout(idle); if (editOn) idle = setTimeout(done, IDLE()); };
    function editPaint() {
      const on = pressed(BUILD).length > 0; if (on === editOn) return;
      editOn = on; document.body.classList.toggle('editmap', on);
      for (const id of ['bedit', 'bdone']) { const el = document.getElementById(id); if (el) hide(el, !on); }
      wake();
    }
    window.BoardEdit = Object.freeze({ on: () => editOn });
    // #860: a tool or panel open (Walls, Marks, Fog, Cover, Stickers…), or a flyout: web/board.js moves no token on a tap then
    window.BoardRail = Object.freeze({ busy: () => pressed(PANELS).length > 0 || !!bar.querySelector('.bfly:not([hidden])') });
    document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#bdone')) done(); });
    for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { if (editOn) wake(); }, true);
    const flyOf = g => g.querySelector('.bfly');
    const shut = except => { for (const g of Object.values(groups)) { const f = flyOf(g); if (f && g !== except && !f.hidden) { f.hidden = true; g.querySelector('.brgb').setAttribute('aria-expanded', 'false'); } } };
    // opened from the keyboard (Enter or Space: a click with no pointer), focus goes to its first tool
    // The keyboard in use (#1281): body.bkey from Tab, Enter or Space until the next press of a mouse or finger. A tool
    // picked with a key puts the focus on its panel's ✕; when the panel closes (or the tool has none) it goes back to the
    // group's button, because the picked tool hides with its flyout. A panel that paints itself again as its list arrives
    // (Stickers, Scenes) gets the focus on its new ✕, until the next key. No panel moves then (web/board.css; DESIGN.md §3).
    const keys = on => { if (document.body.classList.contains('bkey') !== on) document.body.classList.toggle('bkey', on); };
    const again = new MutationObserver(() => settle());
    addEventListener('keydown', e => { again.disconnect(); if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') keys(true); }, true);
    addEventListener('pointerdown', () => keys(false), true);
    let via = null, hadPanel = false;
    const settle = () => setTimeout(() => {
      const a = document.activeElement; if (!document.body.classList.contains('bkey') || (a && a !== document.body && a !== via && a.getClientRects().length)) return;
      const p = [...document.querySelectorAll('.bpanel,.bdtools')].find(x => x.getClientRects().length), to = p ? p.querySelector('.bpx') : via;
      if (to) to.focus({ preventScroll: true });
      if (p) again.observe(p, { childList: true });
    }, 0);
    const open = (g, kbd) => { shut(g); const f = flyOf(g), on = f.hidden; f.hidden = !on; g.querySelector('.brgb').setAttribute('aria-expanded', String(on));
      const first = on && kbd && [...f.querySelectorAll('.bb')].find(b => !b.disabled && b.offsetParent); if (first) first.focus(); };
    bar.addEventListener('click', e => {
      const gb = e.target.closest('.brgb:not(.bb)'); if (gb) { open(gb.closest('.brg'), e.detail === 0); return; }
      const tool = e.target.closest('.bb'); if (tool) { via = tool.closest('.brg') && tool.closest('.brg').querySelector('.brgb'); settle(); }
      if (e.target.closest('.bfly .bb')) shut();   // a tool picked: its flyout closes (the tool's own handler runs after, on document)
    });
    // one panel at a time: before a panel's button opens it, the open ones close (each through its own button, so
    // every part keeps its own state right). Capture: this runs before the parts' own click handlers.
    document.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('button'); if (!b || !PANELS.includes(b.id) || b.disabled || b.getAttribute('aria-pressed') === 'true') return;
      if (b.id === 'bdrawbtn') shut();
      for (const o of pressed(PANELS)) if (o !== b) o.click();
    }, true);
    // Escape: the open flyout, else the open panels (not while typing; a token's pop, a question, a picked token or a
    // shown handout have their own Escape in board.js and the parts, and go first)
    addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const fly = bar.querySelector('.bfly:not([hidden])');
      if (fly) { e.stopPropagation(); shut(); const gb = fly.closest('.brg').querySelector('.brgb'); if (gb) gb.focus(); return; }
      const shown = sel => { const el = document.querySelector(sel); return el && !el.hidden && !el.classList.contains('shut'); };
      if (shown('#bpop') || shown('#bask') || shown('#bhoview') || shown('#bsel') || shown('#bminical')) return;
      const on = pressed(PANELS); if (!on.length) return;
      e.stopPropagation(); for (const b of on) b.click();
    }, true);
    // a tap on the map closes the flyout and the list panels
    const stage = () => document.getElementById('bstage');
    document.addEventListener('pointerdown', e => {
      const s = stage(); if (!s || !s.contains(e.target)) return;
      shut(); for (const b of pressed(LISTS)) b.click();
    }, true);
    new MutationObserver(place).observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-pressed'] });
    // body.dm (the DM's tools), body.scr (the central screen's) and the spectator's look are set by class on <body>
    new MutationObserver(place).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    place();
  }
  // ── The right-click and long-press menu (#538 job 2) ─────────────────────────────────────────────────────
  // window.BoardMenu.open({x, y, title, items: [{t, run, h}], sheet}): a menu at the pointer (mouse), or a sheet from the
  // bottom (touch: sheet true). web/board.js works out what's under the pointer and which items go in; this file only
  // shows them. One at a time; Escape, a tap outside or picking an item closes it. Arrow keys move between items.
  // Looks: web/board.css "Context menu".
  let menu = null, back = null;
  function menuClose() {
    if (!menu) return; const m = menu; menu = null; m.remove();
    if (back && back.isConnected) back.focus({ preventScroll: true }); back = null;
  }
  function menuOpen(o) {
    menuClose();
    if (!o || !Array.isArray(o.items) || !o.items.length) return;
    back = document.activeElement;
    const m = document.createElement('div'); m.id = 'bctx'; m.className = 'bctx' + (o.sheet ? ' sheet' : '');
    m.setAttribute('role', 'menu'); m.setAttribute('aria-label', '{{plain:board.menu.label what=' + String(o.title || '') + '}}');
    const h = document.createElement('p'); h.className = 'bctxh'; h.textContent = String(o.title || ''); m.appendChild(h);
    o.items.forEach((it, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'bctxi'; b.setAttribute('role', 'menuitem'); b.dataset.i = i; b.textContent = it.t;
      if (it.h) { const s = document.createElement('span'); s.className = 'bctxsub'; s.textContent = it.h; b.appendChild(s); }   // an item's help line (#697: Show's "Players see it even in fog.")
      m.appendChild(b); });
    if (o.sheet) { const c = document.createElement('button'); c.type = 'button'; c.className = 'btn small bctxc'; c.dataset.i = 'x'; c.textContent = '{{board.menu.close}}'; m.appendChild(c); }
    // the sheet opens under the finger that held: its lift is no tap on an item (#1164); a press of its own comes first (a key's click has detail 0)
    let own = !o.sheet; m.addEventListener('pointerdown', () => { own = true; });
    m.addEventListener('click', e => { const b = e.target.closest('button'); if (!b || (!own && e.detail)) return; const it = o.items[+b.dataset.i]; menuClose(); if (it && typeof it.run === 'function') it.run(); });
    m.addEventListener('contextmenu', e => e.preventDefault());
    (document.getElementById('board') || document.body).appendChild(m);
    if (!o.sheet) {   // at the pointer, kept on screen
      const r = m.getBoundingClientRect(), x = Math.max(8, Math.min(+o.x || 0, innerWidth - r.width - 8)), y = Math.max(8, Math.min(+o.y || 0, innerHeight - r.height - 8));
      m.style.left = x + 'px'; m.style.top = y + 'px';
    }
    menu = m; const f = m.querySelector('.bctxi'); if (f) f.focus({ preventScroll: true });
  }
  addEventListener('keydown', e => {
    if (!menu) return;
    const items = [...menu.querySelectorAll('button')], i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); menuClose(); return; }   // (only the menu: the rail's Escape on window too would close the panels)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
    else if (e.key === 'Tab') { e.preventDefault(); items[(i + (e.shiftKey ? items.length - 1 : 1)) % items.length].focus(); }
  }, true);
  // a press anywhere else closes it; on the map that press does nothing else (as a native menu), elsewhere (the rail,
  // a panel) it goes on to its button
  document.addEventListener('pointerdown', e => {
    if (!menu || menu.contains(e.target)) return;
    menuClose(); const s = document.getElementById('bstage'); if (s && s.contains(e.target)) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  window.BoardMenu = Object.freeze({ open: menuOpen, close: menuClose, isOpen: () => !!menu });

  // The panels' "?" (#866, M8): every tool panel and tools row folds its how-to text (.bhow, .bdhint) behind one "?";
  // pressing any of them shows or hides the help in every panel (body.bhelpon, web/board.css), so it stays as the DM
  // left it while panels repaint. The "?" sits in the panel's head (head, below).
  const helpOn = () => document.body.classList.contains('bhelpon');
  const helpHtml = () => '<button type="button" class="bhelpbtn" aria-expanded="' + helpOn() + '" aria-label="{{attr:board.help.label}}" title="{{attr:board.help.label}}"><span aria-hidden="true">?</span></button>';
  // The one head every panel wears (#1076; DESIGN.md §12 "Panels over play", as the sheet's drawers): its title, the ringed
  // "?" beside it when the panel folds help away, the round ✕ at the right. close: the ✕'s own data-… hook; before: a
  // button in front of the title (the map library's way back); id: the title's id, for aria-labelledby.
  window.BoardHelp = Object.freeze({ head: (title, close, { help = false, before = '', id = '' } = {}) => '<div class="bphead">' + before + '<h2 class="bptitle"' + (id ? ' id="' + id + '"' : '') + '>' + title + '</h2>' + (help ? helpHtml() : '')
    + '<button type="button" class="iconbtn bpx" ' + close + ' aria-label="{{attr:sheet.header.close}}"><span aria-hidden="true">✕</span></button></div>' });
  let held = null;
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.bhelpbtn');
    if (!b) { if (held && e.target.closest && e.target.closest('button')) { held.style.maxHeight = ''; held = null; } return; }
    // on a phone the panel stands on the bottom edge: the help scrolls inside its height, so the "?" and ✕ stay under the finger (#1112);
    // any other button frees it: what it puts in the panel (the QR code) needs its own room
    const p = b.closest('.bphead').parentElement, on = !helpOn(); if (held) held.style.maxHeight = ''; held = null;
    if (on && innerWidth <= 640) { held = p; p.style.maxHeight = p.offsetHeight + 'px'; }
    document.body.classList.toggle('bhelpon', on);
    for (const x of document.querySelectorAll('.bhelpbtn')) x.setAttribute('aria-expanded', String(helpOn()));
  });

  const find = () => { const bar = document.getElementById('bbar'); if (bar) { mount(bar); return true; } return false; };
  if (!find()) { const mo = new MutationObserver(() => { if (find()) mo.disconnect(); }); mo.observe(document.body || document.documentElement, { childList: true, subtree: true }); }
})();
