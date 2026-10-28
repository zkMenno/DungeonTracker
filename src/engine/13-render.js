/* ============================================================================
   §13 RENDER — the whole page, built once; panels repaint themselves after that
   Defines: TABS ([key, label]) and TAB_EMO, CORE_PANELS, panelFn(), PANEL_ORDER, crestHtml(), bindCrest(), render().
   Relies on: PACK, DATA, D, VIEW, INITIALS, AVATAR, esc, $ (§2–§3), ui (§3), autoCombos (§9), every panel builder (§8b–§11,
   §17) and, inside render(), the binders and painters of §4 and §10–§19. The tab list is fixed as this file loads,
   so autoCombos() runs here once. render() runs at start-up (end of §21) and again whenever the whole page changes.
   ============================================================================ */
// ── Tabs ───────────────────────────────────────────────────────────────────────────────────────────────────
// Tabs come from the pack: [key, label, emoji]. Core panels below; the pack can add its own (PACK.panels) or override one.
// a character with spells gets a Spells tab right after the first tab, unless the pack already places it
const PTABS = PACK.tabs.slice();
if ((DATA.spells||[]).length && !PTABS.some(t => t[0]==='spells')) PTABS.splice(1, 0, ['spells','{{sheet.page.tabSpells}}','🪄']);
// a character without hand-written combos gets a Combos tab when there are automatic ones: right after Spells, or
// after the first tab when there's no Spells tab (unless the pack already places one)
if (!PTABS.some(t => t[0]==='combos') && !PACK.combos && autoCombos().length) PTABS.splice(PTABS.findIndex(t => t[0]==='spells') + 1 || 1, 0, ['combos','{{sheet.page.tabCombos}}','💥']);
const TABS = PTABS.map(([k,l]) => [k,l]);
const TAB_EMO = Object.fromEntries(PTABS.map(([k,,e]) => [k,e]));
// the panel builder for each core tab
const CORE_PANELS = { spells:spellsPanel, combat:combatPanel, combos:combosPanel, notes:notesPanel, stats:() => statsCards()+skillsCard(), gear:gearPanel, traits:traitsPanel };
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
// Build the whole page into #app: header (name, Rest, ☰, vitals, drawers, tabs), the desktop sidebars, every panel,
// the ↕ Sections button and the roll dock; then bind and paint the live parts. msg = an optional line under the
// header (#syncmsg). Later updates repaint parts in place; this runs again only when the whole page changes.
function render(msg){
  document.body.classList.toggle('viewonly', VIEW);
  // a saved tab this sheet doesn't have (another character's, an older version's) would leave every panel hidden
  if (!TABS.some(t => t[0] === ui.tab)) ui.tab = TABS[0][0];
  $('#app').innerHTML =
    '<header class="top"><div class="wrap"><div class="idrow"><button class="crest'+(AVATAR?' pic':'')+'" data-act="reload" aria-label="{{attr:sheet.page.reloadTheSheet}}" title="{{attr:sheet.page.reload}}">'+crestHtml()+'</button><div class="who"><h1><button class="namebtn" data-act="reload" title="{{attr:sheet.page.tapToReload}}">'+esc(DATA.name)+'</button></h1><button class="sub subbtn" data-act="reload" title="{{attr:sheet.page.tapToReload}}">{{sheet.page.subtitle species='+esc(DATA.race.name)+' classes='+esc(D.line)+' level='+D.totalLevel+' pb='+sgn(D.pb)+'}}</button></div>'
    + '<div class="sync"><div class="hbtns"><button class="btn" data-act="rest" aria-expanded="false" id="restbtn">{{sheet.page.rest}}</button><button class="btn menubtn" id="menubtn" data-act="menu" aria-label="{{attr:sheet.page.menu}}" aria-expanded="false"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></div></div></div>'
    + '<div id="restbox" class="restbox" hidden></div><div id="menubox" class="restbox" hidden></div><div id="syncmsg" '+(msg?'':'hidden')+' class="syncmsg">'+(msg||'')+'</div>'
    + '<div class="vitals" id="vitals">'+vitalsHtml()+'</div><div id="hpedit" class="hpmenu" hidden></div><div id="rollbox" class="restbox" hidden></div>'
    + '<div class="tabwrap" id="tabwrap"><button class="iconbtn tabstep tsl" data-act="tabprev" aria-label="{{attr:sheet.page.previousSectionLeftArrow}}" title="{{attr:sheet.page.previousSection}}">‹</button><button class="tabarrow l" data-act="tabl" aria-label="{{attr:sheet.page.showEarlierTabs}}" tabindex="-1">‹</button>'
    + '<nav class="tabs" id="tabs" role="tablist" aria-label="{{attr:sheet.page.sheetSections}}">'+TABS.map(([k,l])=>'<button class="tab" role="tab" data-tab="'+k+'" aria-selected="'+(ui.tab===k)+'"><span class="emo" aria-hidden="true">'+TAB_EMO[k]+'</span>'+l+'</button>').join('')+'</nav>'
    + '<button class="tabarrow r" data-act="tabr" aria-label="{{attr:sheet.page.showMoreTabs}}" tabindex="-1">›</button>'
    + '<button class="iconbtn tabstep tsr" data-act="tabnext" aria-label="{{attr:sheet.page.nextSectionRightArrow}}" title="{{attr:sheet.page.nextSection}}">›</button></div></div></header>'
    + '<main><div class="wrap">'+(VIEW ? '<div class="viewbar"><span class="vic" aria-hidden="true">👀</span><span><b>'+esc(DATA.name)+'</b> {{sheet.page.sharedWithYouYou}}</span></div>' : '')+'<div class="grid">'
    + '<aside class="col-stats">'+statsCards()+'</aside><aside class="col-skills">'+skillsCard()+'</aside>'
    + '<div id="panes" class="panes">'
    + PANEL_ORDER.map(k => '<div class="panel" data-panel="'+k+'">'+(panelFn(k) ? panelFn(k)() : '')+'</div>').join('')
    + '<nav class="pager" id="pager" aria-label="{{attr:sheet.page.previousAndNextSection}}"></nav>'
    + '</div></div></div></main><button id="jumpbtn" class="jumpbtn" data-act="jump" aria-expanded="false" aria-label="{{attr:sheet.page.jumpToASection}}" hidden>{{sheet.page.sections}}</button><div id="jumpmenu" class="jumpmenu" hidden></div><div id="dock" class="dock" hidden></div>';
  bindCrest(); bindTabs(); paintRes(); showTab(ui.tab); paintNotes(); paintRest(); paintCoins(); bindTraits(); bindListDrags(); fitDock();
  document.querySelectorAll('main .panel, main aside').forEach(r => { linkify(r); decorate(r); });
  applyAllSecOrder();
}