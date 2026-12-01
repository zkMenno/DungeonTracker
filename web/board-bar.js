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
(() => {
  // [group, icon, short label, long label]; Mark has no flyout of its own (#bdrawbtn is its button)
  const GROUPS = [['view', '👁️', '{{board.rail.view}}', '{{attr:board.rail.view}}'], ['mark'], ['build', '🧱', '{{board.rail.build}}', '{{attr:board.rail.buildLong}}'],
    ['table', '🎲', '{{board.rail.table}}', '{{attr:board.rail.table}}']];
  // each tool's group and place in it (by id, else by data-act); anything new lands at the end of Table
  const ORDER = { view: ['fit', 'all', 'bfollow', 'bminibtn'], build: ['bmapsbtn', 'bgridbtn', 'bwallbtn', 'bcoverbtn', 'bfogbtn', 'bskbtn'],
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
    bar.classList.add('brail'); bar.setAttribute('aria-orientation', 'vertical');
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
      // a group shows while it holds a tool this person can use; its button is marked while one of its tools is on
      for (const g of ['view', 'build', 'table']) {
        const tools = [...groups[g].querySelectorAll('.bfly > .bb')].filter(b => !b.hidden && getComputedStyle(b).display !== 'none');
        hide(groups[g], !tools.length);
        groups[g].querySelector('.brgb').classList.toggle('on', tools.some(b => b.getAttribute('aria-pressed') === 'true'));
      }
      hide(groups.mark, !groups.mark.querySelector('.bb:not([hidden])'));
      busy = false;
    };
    const flyOf = g => g.querySelector('.bfly');
    const shut = except => { for (const g of Object.values(groups)) { const f = flyOf(g); if (f && g !== except && !f.hidden) { f.hidden = true; g.querySelector('.brgb').setAttribute('aria-expanded', 'false'); } } };
    // opened from the keyboard (Enter or Space: a click with no pointer), focus goes to its first tool
    const open = (g, kbd) => { shut(g); const f = flyOf(g), on = f.hidden; f.hidden = !on; g.querySelector('.brgb').setAttribute('aria-expanded', String(on));
      const first = on && kbd && [...f.querySelectorAll('.bb')].find(b => !b.disabled && b.offsetParent); if (first) first.focus(); };
    bar.addEventListener('click', e => {
      const gb = e.target.closest('.brgb:not(.bb)'); if (gb) { open(gb.closest('.brg'), e.detail === 0); return; }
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
  const find = () => { const bar = document.getElementById('bbar'); if (bar) { mount(bar); return true; } return false; };
  if (!find()) { const mo = new MutationObserver(() => { if (find()) mo.disconnect(); }); mo.observe(document.body || document.documentElement, { childList: true, subtree: true }); }
})();
