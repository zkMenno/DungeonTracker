/* ============================================================================
   §13 RENDER — the whole page, built once; panels repaint themselves after that
   Defines: TABS ([key, label]) and TAB_EMO, CORE_PANELS, panelFn(), PANEL_ORDER, crestHtml(), bindCrest(), COPY_OF,
   viewBar(), copyBar(), copyAgain(), copyDelete(), panelSafe(), render() (renderPage() inside batchLayout(), §4: the page is measured once, a frame later).
   Relies on: PACK, DATA, D, VIEW, INITIALS, AVATAR, esc, $ (§2–§3), ui (§3), autoCombos (§9), every panel builder (§8b–§11,
   §17), confirmBox (§17) and setMsg (§15) for the copy banner, and, inside render(), the binders and painters of §4 and §10–§19. The tab list is fixed as this file loads,
   so autoCombos() runs here once. render() runs at start-up (§99) and again whenever the whole page changes.
   ============================================================================ */
// ── Tabs ───────────────────────────────────────────────────────────────────────────────────────────────────
// Tabs come from the pack: [key, label, emoji]. Core panels below; the pack can add its own (PACK.panels) or override one.
// a character with spells gets a Spells tab right after the first tab, unless the pack already places it
const PTABS = PACK.tabs.slice();
if ((DATA.spells||[]).length && !PTABS.some(t => t[0]==='spells')) PTABS.splice(1, 0, ['spells','{{sheet.page.tabSpells}}','🪄']);
// a character without hand-written combos gets a Combos tab (always: the player can make their own, §9b #932): right
// after Spells, or after the first tab when there's no Spells tab (unless the pack already places one)
if (!PTABS.some(t => t[0]==='combos') && !PACK.combos) PTABS.splice(PTABS.findIndex(t => t[0]==='spells') + 1 || 1, 0, ['combos','{{sheet.page.tabCombos}}','💥']);
// every character gets the 📈 Grow tab (§11b): right after Traits, else before Notes, else last (unless the pack places it)
if (!PTABS.some(t => t[0]==='grow')) { const ti = PTABS.findIndex(t => t[0]==='traits'), ni = PTABS.findIndex(t => t[0]==='notes');
  PTABS.splice(ti >= 0 ? ti + 1 : ni >= 0 ? ni : PTABS.length, 0, ['grow','{{sheet.page.tabGrow}}','📈']); }
// a signed-out visitor of a Public sheet (#548, web/sheet-boot.js): no Notes tab, its notes stay the owner's
const TABS = PTABS.filter(([k]) => !(window.SHEET.visitor && k === 'notes')).map(([k,l]) => [k,l]);
const TAB_EMO = Object.fromEntries(PTABS.map(([k,,e]) => [k,e]));
// the panel builder for each core tab
const CORE_PANELS = { spells:spellsPanel, combat:combatPanel, combos:combosPanel, notes:notesPanel, stats:statsTab, gear:gearPanel, traits:traitsPanel, grow:growPanel };
// panel builder for a tab key: the pack's (PACK.panels) first, then core. Combos always uses combosPanel, which
// adds the favourites and then calls the pack's own combos layout itself.
const panelFn = k => k === 'combos' ? combosPanel : (PACK.panels && PACK.panels[k]) || CORE_PANELS[k];
// DOM order of panels: combat, combos, notes, stats, gear in their historic order (stats always, for the phone
// layout), then every other tab (spells, traits, pack tabs) in tab order
const PANEL_ORDER = ['combat','combos','notes','stats','gear'].filter(k => TABS.some(t=>t[0]===k) || k==='stats')
  .concat(TABS.map(t=>t[0]).filter(k => !['combat','combos','notes','stats','gear'].includes(k)));
// ── Crest ──────────────────────────────────────────────────────────────────────────────────────────────────
// What the round crest holds: the initials, with the D&D Beyond portrait on top when there is one (AVATAR, web app
// only). The theme's ring is drawn over the picture (.crest.pic::after in app.css).
const crestHtml = () => '<span class="crestini">'+esc(INITIALS)+'</span>'
  + (AVATAR ? '<img class="crestpic" src="'+esc(AVATAR)+'" alt="" decoding="async" referrerpolicy="no-referrer">' : '');
// A portrait that can't load is taken out, so the initials show. Bound after each render: the CSP forbids inline
// onerror handlers. An image that already failed (complete, no size) is dropped at once.
function bindCrest(){
  document.querySelectorAll('.crestpic').forEach(img => {
    const drop = () => { const c = img.closest('.crest'); img.remove(); if (c) c.classList.remove('pic'); };
    if (img.complete && !img.naturalWidth) drop(); else img.addEventListener('error', drop, {once:true});
  });
}
// ── Banners: a shared sheet, a private copy of one (web app) ───────────────────────────────────────────────
// A sheet someone shares with you (VIEW) says so, with a link to play a private copy of it on this device
// (?copy=1, web/sheet-boot.js; "Play my copy" once there is one). An <a>, not a button, so the read-only guard
// (§20) lets it through. The copy itself (COPY_OF, set by sheet-boot.js: {name, handle, copiedAt, original}) says
// where it came from, with Open original · Recopy… · Delete copy (copyAgain / copyDelete below).
const COPY_OF = window.SHEET.copy ? window.SHEET.copyOf : null;
// A signed-out visitor of a Public sheet (#548) reads that it shows the sheet as it was when opened, and "Make your own
// copy" signs in first (web/sheet-boot.js sends ?copy=1 to sign-in), then makes the same copy.
const viewBar = () => '<div class="viewbar"><span class="vic" aria-hidden="true">👀</span><span><b>'+esc(DATA.name)+'</b> '+(window.SHEET.visitor ? '{{sheet.page.publicVisitor}}' : '{{sheet.page.sharedWithYouYou}}')+'</span>'
  + '<a class="btn small" href="?copy=1">'+(window.SHEET.visitor ? '{{sheet.page.makeACopy}}' : window.SHEET.hasCopy ? '{{sheet.page.playMyCopy}}' : '{{sheet.page.playACopy}}')+'</a></div>';
const copyBar = () => '<div class="copybar"><span class="vic" aria-hidden="true">🎭</span><span>{{sheet.page.copyBanner name='+escName(COPY_OF.name || DATA.name)+' handle='+escName(COPY_OF.handle)
  + ' when='+new Date(COPY_OF.copiedAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})+'}}</span>'
  + '<span class="copybtns"><a class="btn small" href="'+esc(COPY_OF.original)+'">{{sheet.page.openOriginal}}</a><button class="btn small" data-act="copyagain">{{sheet.page.recopy}}</button>'
  + '<button class="btn small danger" data-act="copydelete">{{sheet.page.deleteCopy}}</button></span></div>';
// Recopy…: asks first, then sheet-boot.js takes the original's data as it is now and reloads (a new syncedAt starts
// the tracker over, §3). It can fail (offline, no longer shared): said under the header.
async function copyAgain(){
  if (!await confirmBox('{{sheet.page.recopyTitle name='+escName(DATA.name)+'}}', '{{sheet.page.recopyBody}}', '{{sheet.page.recopyOk}}', false)) return;
  try { await window.SHEET.recopy(); } catch(e) { setMsg('{{sheet.page.recopyFailed error='+esc((e && e.message) || e)+'}}'); }
}
// Delete copy: asks first, then sheet-boot.js removes the copy and every tracker and notes key of it, and opens the original.
async function copyDelete(){
  if (!await confirmBox('{{sheet.page.deleteTitle name='+escName(DATA.name)+'}}', '{{sheet.page.deleteBody}}', '{{sheet.page.deleteCopy}}')) return;
  window.SHEET.drop();
}
// One panel's HTML; if drawing it throws (odd data from D&D Beyond or an old saved tracker), that panel shows a short
// note and the rest of the sheet still works. Before (edge-case hunt, 1 Nov 2026) one bad panel blanked the whole page.
function panelSafe(k){
  try { return panelFn(k)(); }
  catch (err) { try { console.error('panel ' + k, err); } catch (_) {}
    return '<section class="card"><p class="small muted" style="margin:0">{{sheet.page.panelFailed}}</p></section>'; }
}
// (The name never gets cut to a few letters: it may take two lines, h1.long is a step smaller on phones, and on phones
// shares the header's first row only with ☰ and the full-screen button; app.css "Header".)
// Build the whole page into #app: header (name with full screen and ☰ on its row, the line under it with Conditions
// and Rest, vitals, drawers, tabs), the desktop sidebars, every panel,
// the ↕ Sections button and the roll dock; then bind and paint the live parts. msg = an optional line under the
// header (#syncmsg). Later updates repaint parts in place; this runs again only when the whole page changes.
function render(msg){ batchLayout(() => renderPage(msg)); }
// render()'s writes; what measures the page (fitTiles, tabIntoView, tabEdges, fitDock, paintJump) waits for one frame
// after it (§4 batchLayout), so the fresh page is laid out once, not once per measurement (8 Nov: ~200 ms at boot on a
// 4× slowed phone).
function renderPage(msg){
  document.body.classList.toggle('viewonly', VIEW);
  // a saved tab this sheet doesn't have (another character's, an older version's) would leave every panel hidden
  if (!TABS.some(t => t[0] === ui.tab)) ui.tab = TABS[0][0];
  // an open roll card stays through a redraw (another device's save that adds or drops an item redraws the page:
  // the attack under way vanished between hit and damage; sync-edge test, 8 Nov). Its clicks are delegated (§20).
  const openDock = $('#dock') && !$('#dock').hidden ? $('#dock') : null;
  const typed = keepTyped();   // a note half written stays too (#1216: opening Gear, or a sync, took it)
  const vh = vitalsHtml(), crh = condRow(), cbh = condBtn();   // (kept on their elements below: putHtml, §12)
  $('#app').innerHTML =
    '<header class="top"><div class="wrap"><div class="idrow"><button class="crest'+(AVATAR?' pic':'')+'" data-act="reload" title="{{attr:sheet.page.reload}}">'+crestHtml()+'<span class="vh">{{sheet.page.reloadTail}}</span></button><div class="who"><h1'+(String(DATA.name||'').length > 16 ? ' class="long"' : '')+'><button class="namebtn" data-act="reload" title="{{attr:sheet.page.tapToReload}}"><span class="nm">'+esc(DATA.name)+'</span></button></h1>'+whoShort('whodesk')+'</div>'
    + '<div class="hbtns tbtns">'+boardBtn()+fsBtn()+'<button class="btn menubtn" id="menubtn" data-act="menu" aria-label="{{attr:sheet.page.menu}}" aria-expanded="false"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></div>'
    + '<div class="sync"><div class="hbtns">'+cbh+'<button class="btn" data-act="rest" aria-expanded="false" id="restbtn">'+restLabel()+'</button></div></div></div>'
    + '<div class="fold"><div class="foldin"><div id="restbox" class="restbox" hidden></div></div></div><div class="fold"><div class="foldin"><div id="menubox" class="restbox" hidden></div></div></div><div id="syncmsg" '+(msg?'':'hidden')+' class="syncmsg">'+(msg||'')+'</div>'
    + '<div class="vitals" id="vitals">'+vh+'</div><div class="condrow" id="condrow">'+crh+'</div><div id="turnstrip" class="turnwrap">'+trStrip()+'</div><div class="fold"><div class="foldin"><div id="hpedit" class="hpmenu" hidden></div></div></div><div class="fold"><div class="foldin"><div id="rollbox" class="restbox" hidden></div></div></div>'
    // the tab strip sits in .tabbar: display:contents at the top (no box of its own, so the header's grid is unchanged);
    // fixed to the bottom of the screen when the player picks Tabs: Bottom in ☰ (§15 applyTabBar, app.css "Tabs at the bottom")
    + '<div class="tabbar" id="tabbar"><div class="tabwrap" id="tabwrap"><button class="iconbtn tabstep tsl" data-act="tabprev" aria-label="{{attr:sheet.page.previousSectionLeftArrow}}" title="{{attr:sheet.page.previousSection}}">‹</button><button class="tabarrow l" data-act="tabl" aria-label="{{attr:sheet.page.showEarlierTabs}}" tabindex="-1">‹</button>'
    + '<nav class="tabs" id="tabs" role="tablist" aria-label="{{attr:sheet.page.sheetSections}}">'+TABS.map(([k,l])=>'<button class="tab" role="tab" data-tab="'+k+'" aria-selected="'+(ui.tab===k)+'"><span class="emo" aria-hidden="true">'+TAB_EMO[k]+'</span>'+l+'</button>').join('')+'</nav>'
    + '<button class="tabarrow r" data-act="tabr" aria-label="{{attr:sheet.page.showMoreTabs}}" tabindex="-1">›</button>'
    + '<button class="iconbtn tabstep tsr" data-act="tabnext" aria-label="{{attr:sheet.page.nextSectionRightArrow}}" title="{{attr:sheet.page.nextSection}}">›</button></div>'
    // ↕ Sections and its menu: at the end of this row on phones and tablets, a floating button elsewhere (§14, app.css)
    + '<button id="jumpbtn" class="jumpbtn" data-act="jump" aria-expanded="false" hidden>'+'{{sheet.page.sections}}'.replace(/ (.+)/, ' <span class="jw">$1</span>')+'<span class="vh">{{sheet.page.jumpTail}}</span></button><div id="jumpmenu" class="jumpmenu" hidden></div></div></div></header>'
    + '<main><div class="wrap">'+(VIEW ? viewBar() : COPY_OF ? copyBar() : '')+'<div id="cobox">'+(typeof SR !== 'undefined' && SR ? coLine() : '')+'</div><div id="chestbox" class="chestwrap">'+chCard()+'</div><div class="grid">'
    + '<aside class="col-stats" aria-label="{{attr:sheet.page.statsAside}}">'+statsCards()+'</aside><aside class="col-skills" aria-label="{{attr:sheet.page.skillsAside}}">'+skillsCard()+'</aside>'
    + '<div id="panes" class="panes">'
    + PANEL_ORDER.map(k => '<div class="panel" data-panel="'+k+'">'+(panelFn(k) ? panelSafe(k) : '')+'</div>').join('')
    + '<nav class="pager" id="pager" aria-label="{{attr:sheet.page.previousAndNextSection}}"></nav>'
    + '</div></div></div></main><div id="dock" class="dock" hidden></div>';
  if (openDock) $('#dock').replaceWith(openDock);
  [['#vitals', vh], ['#condrow', crh], ['#condbtn', cbh]].forEach(([q, h]) => { const e = $(q); if (e) e._html = h; });   // paintVitals skips what didn't change (§12 putHtml)
  bindCrest(); watchTiles(); fitHdr(); applyTabBar(); bindTabs(); paintRes(); showTab(ui.tab); paintNotes(); paintRest(); paintCoins(); bindTraits(); bindListDrags(); fitDock(); if (typeof trFit === 'function') trFit();
  markPage(...document.querySelectorAll('main .panel, main aside'));   // one walk of the page's text, the header's included (§16, #89)
  typed();
  applyAllSecOrder(); paneSync();   // a box drawn open by this render (§4)
}