/* ============================================================================
   §14 QUICK JUMP AND SECTION ORDER
   The ↕ Sections button (#jumpbtn: at the end of the tab row on phones and tablets, #1042; floating on a computer and on
   short screens, app.css) opens #jumpmenu: jump to a card on the open tab, or ↕ Reorder to move
   cards up and down (and, on the Combat tab, attacks). Card order is saved per tab in ui.secOrder (this device only).
   Defines: jumpClear, jumpSecs, secBlocks, applySecOrder, applyAllSecOrder, moveSec, paintJump, closeJump, jumpAnim, openJump,
   jumpTo, showTab, tabIntoView. Uses: ui/saveUi (§03), $ and esc (§02), reduceMotion (§04), atkItems (§10), WORD.
   showTab sits here, not in §15, because every tab switch repaints the jump button. It calls tabEdges and
   paintPager (§15); that's fine because nothing calls showTab before the whole script has loaded.
   ============================================================================ */

// ── Sections of the open tab ───────────────────────────────────────────────────────────────────────────────
// The sections the jump menu lists: titled blocks of the open panel that are on screen, as {el, t}.
function jumpSecs(){
  const panel = document.querySelector('.panel.on'); if (!panel) return [];
  return secBlocks(panel).filter(b => b.t && b.els[0].offsetParent).map(b => ({el:b.els[0], t:b.t}));
}
// Split a panel into blocks, as [{t: heading text, els: [elements]}]. A block is a top-level element with a heading
// plus any heading-less elements right after it (e.g. a combo list under its section header). Leading elements
// without a heading form a block with t ''. The pager and nav are skipped.
function secBlocks(panel){
  const out = [];
  [...panel.children].forEach(el => {
    if (el.matches('nav,.pager') ) return;
    const h2 = el.matches('section.card') ? (el.querySelector('h2') || el.querySelector('.cardhead h3')) : el.querySelector(':scope > section.card h2');
    if (h2) out.push({t: h2.textContent.trim(), els: [el]});
    else if (out.length) out[out.length-1].els.push(el);
    else out.push({t: '', els: [el]});
  });
  return out;
}
// ── Card order ─────────────────────────────────────────────────────────────────────────────────────────────
// Apply this device's saved card order to one panel. A block not in the saved list (a card added since, or one that
// only shows sometimes, like Key items) stays right after the block it follows on the page, or first if nothing
// listed comes before it; it used to go to the very end, which hid the Gear tab's Key items (then Custom items) below everything for
// anyone who had ever reordered that tab (Menno, 25 Nov). Everything is re-inserted before the pager so it stays last.
function applySecOrder(panel){
  const ord = (ui.secOrder || {})[panel.dataset.panel]; if (!ord || !ord.length) return;
  const blocks = secBlocks(panel), at = new Map();
  blocks.forEach((b, k) => { const i = ord.indexOf(b.t); if (i >= 0) { at.set(b, i); return; }
    let j = k - 1; while (j >= 0 && ord.indexOf(blocks[j].t) < 0) j--;
    at.set(b, j < 0 ? -1 : ord.indexOf(blocks[j].t) + 0.5); });
  const pos = b => at.get(b);
  const anchor = panel.querySelector(':scope > nav.pager');
  blocks.map((b,i)=>[b,i]).sort((a,b2) => (pos(a[0]) - pos(b2[0])) || (a[1]-b2[1])).forEach(([b]) => b.els.forEach(el => panel.insertBefore(el, anchor || null)));
}
// Apply the saved card order on every panel.
function applyAllSecOrder(){ document.querySelectorAll('main .panel').forEach(applySecOrder); }
let jumpEdit = false;   // true while the menu shows the Reorder view
// Swap titled section i with its neighbour (d = -1 up, +1 down), save the new order and redraw the Reorder view.
function moveSec(i, d){
  const panel = document.querySelector('.panel.on'); if (!panel) return;
  const blocks = secBlocks(panel).filter(b => b.t), j = i + d; if (j < 0 || j >= blocks.length) return;
  const titles = blocks.map(b => b.t); [titles[i], titles[j]] = [titles[j], titles[i]];
  ui.secOrder = Object.assign({}, ui.secOrder, {[panel.dataset.panel]: titles}); saveUi();
  applySecOrder(panel); openJump(true);
}
// ── The ↕ Sections menu ────────────────────────────────────────────────────────────────────────────────────
// Show the ↕ Sections button only when the open tab has two or more sections; closes the menu.
// (During render() it waits for render's frame, §4 batchLayout: jumpSecs measures the page.)
function paintJump(){ if (measureLater(paintJump)) return; const b = $('#jumpbtn'); if (!b) return; b.hidden = jumpSecs().length < 2; closeJump(); jumpClear(); }
// Where it floats, the button steps aside while you scroll down (body.jumpaway: it would cover what you're reading); scrolling up, a
// pause in scrolling (600 ms) or the top of the page brings it back (break-ui review, 10 Nov). Not while its menu is open.
// It also stays aside for as long as one of the purse's controls (coins, Spend, Gain) would sit under it (#1032): those are
// tapped again and again with one thumb. offsetTop, not a rect: the step aside moves the button 12 px.
function jumpOverCoins(){
  const b = $('#jumpbtn'), box = $('#coinbox'); if (!b || b.hidden || !box || !box.offsetParent) return false;
  const t = b.offsetTop, l = b.offsetLeft, bt = t + b.offsetHeight, r = l + b.offsetWidth;
  return [...box.querySelectorAll('button,input,summary')].some(e => { const c = e.getBoundingClientRect(); return c.width && c.bottom > t && c.top < bt && c.right > l && c.left < r; });
}
function jumpClear(down){ const m = $('#jumpmenu'); document.body.classList.toggle('jumpaway', !(m && !m.hidden) && (!!down || jumpOverCoins())); }
addEventListener('resize', () => jumpClear(), { passive: true });
(() => { let lastY = window.scrollY, idle = 0;
  window.addEventListener('scroll', () => { const y = window.scrollY, d = y - lastY; if (Math.abs(d) < 6) return; lastY = y;
    jumpClear(d > 0 && y > 80);
    clearTimeout(idle); idle = setTimeout(jumpClear, 600); }, { passive: true });
})();
// Close the jump menu (and leave Reorder). Animated: the menu is emptied once it has shrunk, unless it reopened
// in the meantime.
function closeJump(){
  jumpEdit = false; const m = $('#jumpmenu'), b = $('#jumpbtn');
  if (b) b.setAttribute('aria-expanded','false');
  if (!m || m.hidden) return;
  const hide = () => { m.hidden = true; m.innerHTML = ''; };
  if (reduceMotion() || !m.animate) return hide();
  jumpAnim(m, false).finished.then(() => { if (b && b.getAttribute('aria-expanded') !== 'true') hide(); }, () => {});
}
let jumpA = null;   // the running menu animation, cancelled when a new one starts
// Open/close animation: the menu grows out of the ↕ Sections button and shrinks back into it (scaled from the
// button's centre), and the button gives a small press. Returns the Animation.
function jumpAnim(m, open){
  const b = $('#jumpbtn'); if (jumpA) jumpA.cancel();
  if (b) { const mr = m.getBoundingClientRect(), br = b.getBoundingClientRect();
    m.style.transformOrigin = (br.left + br.width/2 - mr.left)+'px '+(br.top + br.height/2 - mr.top)+'px'; }
  const shut = {transform:'scale(.12)', opacity:0, borderRadius:'999px'}, full = {transform:'none', opacity:1};
  jumpA = m.animate(open ? [shut, full] : [full, shut], open
    ? {duration:260, easing:'cubic-bezier(.2,.9,.25,1.08)'}
    : {duration:170, easing:EASE.out, fill:'forwards'});
  if (b && b.animate) b.animate([{transform:'scale(1)'},{transform:'scale(.92)'},{transform:'scale(1)'}], {duration:200, easing:'ease-out'});
  return jumpA;
}
// Open the jump menu, or close it when it's already open. keep = redraw in place (after a move) instead of toggling.
// Two views: Jump to (a button per section) and Reorder (▲ ▼ per section, the drag-handles switch, plus the attack
// order on Combat).
function openJump(keep){
  const m = $('#jumpmenu'), b = $('#jumpbtn'); if (!m) return;
  if (!m.hidden && !keep && b.getAttribute('aria-expanded') === 'true') return closeJump();
  const wasShut = m.hidden || b.getAttribute('aria-expanded') !== 'true';
  if (wasShut) fitDock();   // (--hdrB: under the header the menu ends above the screen's edge; the header's height changes as you scroll)
  if (jumpEdit) {
    const panel = document.querySelector('.panel.on'), blocks = panel ? secBlocks(panel).filter(x => x.t) : [];
    m.innerHTML = '<div class="jumph jumprow"><span>{{sheet.jump.reorderSections}}</span><button class="btn small done" data-act="jumpedit">'+WORD.ok+'</button></div>'
      + blocks.map((x,i) => '<div class="jumpi jumpord"><span class="jt">'+esc(x.t)+'</span><span class="jarrows"><button class="btn small" data-act="secmove" data-i="'+i+'" data-d="-1"'+(i?'':' disabled')+' aria-label="{{attr:sheet.jump.moveUp}}">▲</button><button class="btn small" data-act="secmove" data-i="'+i+'" data-d="1"'+(i<blocks.length-1?'':' disabled')+' aria-label="{{attr:sheet.jump.moveDown}}">▼</button></span></div>').join('');
    // the drag grips on every list (#681, Menno 9 Dec): off, rows drag with the mouse or a finger's hold; on, a grip on
    // the left of each row drags at once and its ↑ / ↓ keys move it (this device, every character: gripsOn, §11)
    m.innerHTML += '<div class="jumpi jumpgrip"><span class="jt" id="jgripl">{{sheet.jump.grips}}</span><button class="sw" role="switch" data-act="gripsw" aria-checked="'+gripsOn()+'" aria-labelledby="jgripl"><span></span></button></div>';
    if (ui.tab === 'combat') {   // weapon order lives here too
      const items = atkItems(), n = items.length;
      m.innerHTML += '<div class="jumph jumprow"><span>{{sheet.jump.reorderAttacks}}</span></div>'
        + items.map(([k],i) => '<div class="jumpi jumpord"><span class="jt">'+esc(k)+'</span><span class="jarrows"><button class="btn small" data-act="wmove" data-k="'+esc(k)+'" data-d="-1"'+(i?'':' disabled')+' aria-label="{{attr:sheet.jump.moveUp}}">▲</button><button class="btn small" data-act="wmove" data-k="'+esc(k)+'" data-d="1"'+(i<n-1?'':' disabled')+' aria-label="{{attr:sheet.jump.moveDown}}">▼</button></span></div>').join('');
    }
    m.hidden = false; b.setAttribute('aria-expanded','true'); if (wasShut && !reduceMotion() && m.animate) jumpAnim(m, true); return;
  }
  const secs = jumpSecs(), emo = s => { const e = s.el.querySelector('h2 .emo'); return e ? e.textContent : '•'; };
  m.innerHTML = '<div class="jumph jumprow"><span>{{sheet.jump.jumpTo}}</span><button class="btn small" data-act="jumpedit">{{sheet.jump.reorder}}</button></div><button class="jumpi" data-act="jumpto" data-i="-1"><span class="je">⬆️</span>{{sheet.jump.topOfThePage}}</button>'
    + secs.map((s,i) => '<button class="jumpi" data-act="jumpto" data-i="'+i+'"><span class="je">'+esc(emo(s))+'</span>'+esc(s.t.replace(emo(s),'').trim())+'</button>').join('');
  m.hidden = false; b.setAttribute('aria-expanded','true'); if (wasShut && !reduceMotion() && m.animate) jumpAnim(m, true);
}
// Scroll section i to just below the sticky header and flash it (i < 0 = top of the page).
function jumpTo(i){
  closeJump();
  if (i < 0) return window.scrollTo({top:0, behavior: reduceMotion() ? 'auto' : 'smooth'});
  const s = jumpSecs()[i]; if (!s) return;
  const top = $('.top'), hb = top ? top.getBoundingClientRect().height - hdrUpNow() : 0;   // (the name's row scrolls away, #78)
  window.scrollTo({top: s.el.getBoundingClientRect().top + window.scrollY - hb - 10, behavior: reduceMotion() ? 'auto' : 'smooth'});
  s.el.classList.add('jumped'); setTimeout(() => s.el.classList.remove('jumped'), 900);
}
// a click anywhere outside the menu and its button closes the menu (capture phase, before other handlers)
document.addEventListener('click', e => { if (!e.target.closest('#jumpmenu,#jumpbtn')) closeJump(); }, true);

// ── Showing a tab ──────────────────────────────────────────────────────────────────────────────────────────
// Switch to tab k without re-rendering: toggle panels and tab states, save it, scroll the tab strip so the tab shows,
// and refresh the strip edges, pager and jump button; a real change of tab may bring the tab tips (§99). On desktop Stats is the sidebar, so it opens Combat instead.
function showTab(k){
  if (spellsDirty && k === 'spells') paintSpells(true);   // it was skipped while hidden (§8b)
  if (k === 'combos') combosFresh(true);
  if (growDirty && k === 'grow') paintGrow();   // built when first opened (§11b)
  if (k==='stats' && window.matchMedia('(min-width:1040px)').matches) k = 'combat';
  // an unknown tab (a saved one this sheet doesn't have) would hide every panel: fall back to the first tab
  const vis = visTabs(); if (!vis.includes(k)) k = vis.includes(TABS[0][0]) ? TABS[0][0] : vis[0];
  const was = ui.tab; if (was !== k) tabY[was] = window.scrollY;   // (§15: a tab opens again where it was left)
  ui.tab = k; saveUi();
  document.querySelectorAll('.tab').forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab===k)));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('on', p.dataset.panel===k));
  paintJump(); tabIntoView(); tabEdges(); paintPager();   // (paintJump first: ↕ Sections takes its place from the strip, #1042)
  foldFitSoon();   // (the folds that fit their line, now that this tab shows: §10 foldFit, H13-7)
  if (k === 'gear' || k === 'combat') paintItemIcons();   // the item pictures, only once a tab with items shows (§11, #332; the weapons too, #621)
  if (k === 'gear' && was !== k) giftsLoad();   // a gift or a take request that came in since (§11, #801)
  // the first change of tab brings the "Arrange it" tips (§99, #82), once the new tab has settled
  if (was && was !== k && typeof tipsMeet === 'function') setTimeout(() => tipsMeet(2), 500);
  backSync(true);   // (a step the phone's Back can take, §24)
}
// Scroll the tab strip so the open tab shows whole, clear of the fade and the ‹ › arrow over the strip's ends (44 px,
// app.css .tabwrap::after; #1098: it sat half under them). A tab too wide for that is centred. (During render() it waits for render's
// frame, §4 batchLayout: it measures the tabs.)
function tabIntoView(){
  if (measureLater(tabIntoView)) return;
  const nav = $('#tabs'), act = nav && nav.querySelector('[aria-selected="true"]');
  if (nav && act) { const w = nav.clientWidth, room = Math.max(0, Math.min(44, (w - act.offsetWidth) / 2)), l = act.offsetLeft - nav.offsetLeft - room, r = l + act.offsetWidth + 2 * room;
    if (l < nav.scrollLeft) nav.scrollLeft = Math.max(0, l); else if (r > nav.scrollLeft + w) nav.scrollLeft = r - w; }
}
