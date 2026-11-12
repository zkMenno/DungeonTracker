// ── §18 Menu, rests and Quick roll ─────────────────────────────────────────────────────────────────────────
// The three drawers on the top bar: ☰ menu (General: sync, support, add to home screen; Customise: theme, dice sets,
// tabs at the top or bottom, dice rolling, sounds, others' dice, units; Help: report a bug), 🎲 Quick roll (any check, save, skill
// or tool, favourites on top of their section) and the rest window (short rest with hit dice, long rest, which rolls a magic item's dice of
// charges back: rollCharges). Also bindDragList(), the
// drag-to-reorder helper that §10 uses for its favourite lists too, the sort helpers (sortSelect, sortRows, dragOrder)
// that Quick roll and the Stats tab's skills share, and autoCloseRoll() for confirmation sheets.
// Only one drawer is open at a time: each opener closes the others. On desktop (deskFine) they open as windows; on
// phones fitBox() sizes them to the screen. Swipes and the mouse wheel on a drawer or dialog never scroll the page
// behind it (SCROLL_TRAP).
// Uses: S, save, ui, saveUi, hdTo, hdRest (§3); RES, D, DATA, WORD, esc (§2); DICE_SETS, DICE_GROUPS, DICE_LOOK, DICE_PREVIEW, DICE_CUSTOM, CD_MAX (§6);
//   openDiceMaker, cdForget (§18b, "Make your own", ✎ and 🗑 in the dice list); confirmBox (§17);
//   rollStyleRow (§6b); sndRow (§6d); isDesk, setTabBar (§15, the Tabs row: tabBarRow); unitsRow (§3b); srMenuRow (§23); fx, fxBusy (§5); showRoll, closeRoll, fitDock, deskFine, r (§4); G (§16); window.Skin (web/sw-register.js),
//   window.SHEET (web app).
// State: menuOpen, menuView ('main' | 'sync' | 'dice' | 'skin' | 'tabs' | 'tips' | 'rolling' | 'speed' | 'sounds' | 'units' | 'portrait'), diceEdit, diceDel, restMode, rollBoxOpen, restLog,
//   restSpent, freeOpen, restGen.

// ── ☰ Menu ─────────────────────────────────────────────────────────────────────────────────────────────────
let menuOpen = false;
let menuView = 'main';
// Draws the ☰ menu: back to your characters (web app), Sync, Theme, Dice sets, Feedback. Sections fold open in place
// (menuView); diceEdit swaps the dice list for up/down arrows (its own Aye ends that). Every row applies and saves the
// moment it changes, so the menu has no confirm button: it closes with ×, ☰ again or Escape. Closing empties the box
// and resets the view.
function paintMenu(){
  const box = $('#menubox'), btn = $('#menubtn'); if (!box) return;
  fitDock();
  box.hidden = !menuOpen; if (btn) btn.setAttribute('aria-expanded', String(menuOpen));
  if (!menuOpen) { box.innerHTML = ''; menuView = 'main'; diceEdit = false; diceDel = null; return; }
  // sw(set): a small d20 + d6 swatch in the set's colours, with a CSS hint of its texture (wood grain, frost…)
  const cur = DICE_SETS[ui.dice] ? ui.dice : DEFAULT_DICE, sw = s => { const bg = (s.tex === 'wood' ? 'repeating-linear-gradient(12deg,rgba(110,62,28,.28) 0 1px,transparent 1px 4px),' : s.tex === 'bone' ? 'radial-gradient(circle at 70% 30%,rgba(120,12,10,.6) 0 2px,transparent 3px),radial-gradient(circle at 30% 75%,rgba(120,12,10,.45) 0 1.5px,transparent 2.5px),'
      : s.tex === 'tar' ? 'radial-gradient(ellipse at 30% 25%,rgba(255,255,255,.22),transparent 55%),repeating-linear-gradient(8deg,rgba(255,255,255,.05) 0 1px,transparent 1px 5px),'
      : s.tex === 'hammered' ? 'radial-gradient(ellipse at 30% 25%,rgba(255,255,255,.35),transparent 55%),repeating-linear-gradient(0deg,rgba(255,255,255,.12) 0 1px,transparent 1px 3px),'
      : s.tex === 'caustic' ? 'radial-gradient(ellipse at 35% 35%,rgba(255,255,255,.35) 0 1px,transparent 5px),radial-gradient(ellipse at 70% 65%,rgba(255,255,255,.25) 0 1px,transparent 5px),'
      : s.tex === 'char' ? 'linear-gradient(176deg,transparent 40%,rgba(255,110,20,.75) 42%,transparent 45%),linear-gradient(183deg,transparent 68%,rgba(255,90,10,.6) 70%,transparent 72%),repeating-linear-gradient(178deg,rgba(0,0,0,.35) 0 1px,transparent 1px 4px),'
      : s.tex === 'iron' ? 'radial-gradient(circle at 30% 35%,rgba(0,0,0,.5) 0 1.5px,transparent 2px),radial-gradient(circle at 65% 60%,rgba(0,0,0,.45) 0 1.5px,transparent 2px),radial-gradient(circle at 60% 25%,rgba(150,70,20,.45),transparent 40%),'
      : s.tex === 'map' ? 'radial-gradient(circle at 70% 30%,rgba(170,24,12,.9) 0 1.6px,transparent 2.4px),radial-gradient(circle at 35% 70%,rgba(120,80,40,.35),transparent 45%),repeating-linear-gradient(0deg,rgba(90,60,30,.18) 0 1px,transparent 1px 6px),repeating-linear-gradient(90deg,rgba(90,60,30,.18) 0 1px,transparent 1px 6px),'
      : s.tex === 'marble' ? 'linear-gradient(150deg,transparent 40%,rgba(0,0,0,.35) 42%,transparent 44%),linear-gradient(60deg,transparent 62%,rgba(0,0,0,.25) 63%,transparent 65%),radial-gradient(circle at 30% 30%,rgba(255,255,255,.3),transparent 50%),'
      : s.tex === 'nebula' ? 'radial-gradient(circle at 30% 30%,#fff 0 .8px,transparent 1.3px),radial-gradient(circle at 70% 60%,#fff 0 .8px,transparent 1.3px),radial-gradient(circle at 55% 25%,rgba(255,255,255,.9) 0 .6px,transparent 1px),radial-gradient(ellipse at 40% 60%,rgba(255,255,255,.3),transparent 55%),'
      : s.tex === 'moss' ? 'radial-gradient(circle at 30% 35%,rgba(255,255,255,.7) 0 1.6px,transparent 2.4px),radial-gradient(circle at 65% 65%,rgba(255,255,255,.6) 0 1.2px,transparent 2px),radial-gradient(circle at 60% 30%,rgba(0,0,0,.3),transparent 45%),'
      : s.tex === 'lava' ? 'linear-gradient(160deg,transparent 40%,rgba(255,150,40,.95) 43%,transparent 47%),linear-gradient(60deg,transparent 62%,rgba(255,110,20,.85) 64%,transparent 67%),'
      : s.tex === 'frost' ? 'radial-gradient(circle at 30% 30%,#fff 0 1px,transparent 2px),linear-gradient(135deg,transparent 45%,rgba(255,255,255,.7) 48%,transparent 52%),'
      : s.tex === 'acid' ? 'linear-gradient(90deg,transparent 40%,rgba(170,255,70,.9) 43% 47%,transparent 50%),radial-gradient(circle at 50% 50%,rgba(255,255,255,.18) 0 2px,transparent 3px) 0 0/5px 4px,'
      : s.tex === 'storm' ? 'linear-gradient(110deg,transparent 45%,rgba(235,220,255,.95) 47%,transparent 49%),radial-gradient(circle at 30% 30%,rgba(255,255,255,.35),transparent 45%),radial-gradient(circle at 70% 55%,rgba(255,255,255,.25),transparent 40%),'
      : s.tex === 'gem' ? 'linear-gradient(120deg,transparent 30%,rgba(255,255,255,.45) 45%,transparent 60%),radial-gradient(circle at 30% 30%,#fff 0 1px,transparent 2px),'
      : s.tex === 'seaglass' ? 'radial-gradient(circle at 35% 40%,rgba(255,255,255,.6) 0 1px,transparent 2px),radial-gradient(circle at 65% 70%,rgba(255,255,255,.5) 0 1px,transparent 2px),' : '')+'linear-gradient(160deg,'+s.css[0]+','+s.css[1]+')';
    return '<span class="dsw"><span class="dsw20" style="background:'+bg+';color:'+s.css[2]+'">20</span><span class="dsw6" style="background:'+bg+';color:'+s.css[2]+'">6</span></span>'; };
  // sections fold open in place (one at a time); tapping an open one folds it again
  const chev = open => '<span class="chev mchev'+(open?' open':'')+'" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  // last sync time and the number of differences from D&D Beyond (the change list)
  const when = new Date(DATA.syncedAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}), pend = changes().length;
  const syncOpen = menuView === 'sync', diceOpen = menuView === 'dice', skinOpen = menuView === 'skin';
  // one sync option button (disabled while a sync runs)
  const opt = (act, ico, t, sub, off) => '<button class="dsopt syncopt" id="'+act+'btn" data-act="'+act+'"'+(off||syncing?' disabled':'')+'><span class="mico" aria-hidden="true">'+ico+'</span><span class="dst"><b data-label="'+t+'">'+(syncing?'{{menu.menu.working}}':t)+'</b><span>'+sub+'</span></span></button>';
  const syncBody = '<div class="msub"><div class="diceset">'
    + opt('pull', '⬇️', '{{menu.menu.pullFromDndBeyond}}', '{{menu.menu.dndBeyondThisApp}}')
    // push needs the pack's scheduled tasks (PACK.sync, claude.ai only); the web app only reads D&D Beyond
    + (PACK.sync && PACK.sync.pushTask && !window.SHEET ? opt('push', '⬆️', pend ? (pend===1 ? '{{menu.menu.pushOne}}' : '{{menu.menu.pushMany n='+pend+'}}') : '{{menu.menu.pushChanges}}', pend ? '{{menu.menu.thisAppDndBeyond}}' : '{{menu.menu.nothingToPushMatches}}', !pend) : '')
    // moving to the web app: the claude.ai sheet gives a code, your own web-app copy takes it (§22)
    + (!window.SHEET ? opt('moveout', '📦', '{{menu.menu.moveToTheWeb}}', '{{menu.menu.copyThisTrackerAnd}}')
      : !VIEW && !window.SHEET.trial ? opt('movein', '📥', '{{menu.menu.bringOverFromClaude}}', '{{menu.menu.pasteTheCodeFrom}}') : '')
    + '</div></div>';
  // the dice-set list, grouped; in edit mode each group and set gets ↑ ↓ buttons. First "Make your own" (§18b; greyed
  // out with the reason once this device has CD_MAX sets of its own), and ✎ on each of those sets to change it
  const full = DICE_CUSTOM.length >= CD_MAX;
  const makeRow = diceEdit ? '' : '<button class="dsopt dsmake" data-act="dsmake"'+(full ? ' disabled' : '')+'><span class="mico" aria-hidden="true">🎨</span><span class="dst"><b>{{menu.maker.make}}</b><span>'
      + (full ? '{{menu.maker.full n='+CD_MAX+'}}' : '{{menu.maker.makeSub}}')+'</span></span></button>';
  const diceBody = '<div class="msub"><div class="jumprow dshint" style="margin:0 0 6px"><span class="small muted">'+(diceEdit?'{{menu.menu.moveGroupsOrSets}}':'{{menu.menu.tapASetTo}}')+'</span><button class="btn small'+(diceEdit?' done':'')+'" data-act="diceedit">'+(diceEdit?''+WORD.ok:'{{menu.menu.reorder}}')+'</button></div>'
      + makeRow + diceGroups().map(([gl, keys, gk], gi, groups) => (gl ? (diceEdit && gk
            ? '<div class="dsgh jumprow"><h4 class="menuh" style="margin:0">'+esc(gl)+'</h4><span class="jarrows"><button class="btn small" data-act="dsgmove" data-g="'+gk+'" data-d="-1"'+(gi?'':' disabled')+' aria-label="{{attr:menu.menu.moveGroupUp}}">▲</button><button class="btn small" data-act="dsgmove" data-g="'+gk+'" data-d="1"'+(gi<groups.filter(x=>x[2]).length-1?'':' disabled')+' aria-label="{{attr:menu.menu.moveGroupDown}}">▼</button></span></div>'
            : '<h4 class="menuh dsgh">'+esc(gl)+'</h4>') : '') + '<div class="diceset">'+keys.map((k,i,all) => { const s = DICE_SETS[k];
          return diceEdit
            ? '<div class="dsopt dsord">'+sw(s)+'<span class="dst"><b>'+esc(s.name)+'</b></span><span class="jarrows"><button class="btn small" data-act="dsmove" data-k="'+k+'" data-d="-1"'+(i?'':' disabled')+' aria-label="{{attr:menu.menu.moveUp}}">▲</button><button class="btn small" data-act="dsmove" data-k="'+k+'" data-d="1"'+(i<all.length-1?'':' disabled')+' aria-label="{{attr:menu.menu.moveDown}}">▼</button></span></div>'
            // the row previews a throw; the round box on the right is what picks the set. A player's own set also has
            // ✎ (the maker) and 🗑 (delete: asks on the button, then in a confirm box; diceDelete). Each small button is
            // a 44 px target; the visible circle of the pick box is its inner span.
            : '<div class="dsopt dsrow'+(k===cur?' on':'')+'"><button class="dsprev" data-act="dsprev" data-k="'+k+'" aria-label="{{attr:menu.menu.preview name='+esc(s.name)+'}}">'+sw(s)
              + '<span class="dst"><b>'+esc(s.name)+'</b><span>'+esc(s.desc)+'</span></span><span class="dsroll" aria-hidden="true">🎲</span></button>'
              + (s.custom ? '<span class="dsmine"><button class="dsedit" data-act="dsmine" data-id="'+esc(s.custom)+'" aria-label="{{attr:menu.maker.editSet name='+esc(s.name)+'}}">✎</button>'
                + (diceDel === s.custom ? '<button class="dsdel arm" data-act="dsdel" data-id="'+esc(s.custom)+'">{{menu.maker.deleteAsk name='+esc(s.name)+'}}</button>'
                  : '<button class="dsdel" data-act="dsdel" data-id="'+esc(s.custom)+'" aria-label="{{attr:menu.maker.deleteSet name='+esc(s.name)+'}}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg></button>')+'</span>' : '')
              + '<button class="dspick'+(k===cur?' on':'')+'" data-act="diceset" data-k="'+k+'" aria-pressed="'+(k===cur)+'" aria-label="'+(k===cur?'{{attr:menu.menu.inUse}} ':'{{attr:menu.menu.use}} ')+esc(s.name)+'"><span class="dsdot" aria-hidden="true">'+(k===cur?'✓':'')+'</span></button></div>'; }).join('')+'</div>').join('') + '</div>';
  // web app: one Sync row that opens its own window (§21); claude.ai sheets fold the options open instead. Not on a
  // shared sheet (only its owner syncs) nor on a private copy of one (it never syncs: Recopy… on its banner, §13)
  const webSync = window.SHEET && !VIEW && !window.SHEET.copy
    ? '<button class="menulink" data-act="syncwin"><span class="mico" aria-hidden="true">🔄</span><span class="dst"><b>{{menu.menu.syncWithDndBeyond}}</b><span>{{menu.menu.lastSynced}} '+esc(when)+(pend ? ' '+(pend===1 ? '{{menu.menu.differenceOne}}' : '{{menu.menu.differenceMany n='+pend+'}}') : '')+(DATA_OLD && !window.SHEET.trial ? ' {{menu.menu.syncForNewDetails}}' : '')+'</span></span><span class="mchev" aria-hidden="true">›</span></button>'
    : null;
  box.innerHTML = '<div class="cardhead" style="margin-bottom:8px"><h2 class="boxh">{{menu.menu.menu}}</h2><button class="x2" data-act="menu" aria-label="{{attr:menu.menu.close}}">×</button></div>'
    // more above: a "scroll for more" strip under the header; more below: the drawers' own strip at the bottom edge
    // (.restbox.more::after; markScroll, app.css)
    + '<div class="mscroll mup" aria-hidden="true"><span></span></div>'
    // web app, in groups (Menno, 30 Oct): back to your characters on top (claude.ai sheets have none); General: sync,
    // support, add to home screen; Customise: portrait (§18c), theme, dice sets, how dice roll (§6b), rolling with your party (§23), units;
    // Help: the Help page, report a bug. While dice sets are being reordered (diceEdit) only the sets show.
    + (window.SHEET && !diceEdit ? '<a class="menulink homelink" href="/"><span class="mico" aria-hidden="true">‹</span><span class="dst"><b>'+(window.SHEET.trial && !window.SHEET.copy ? '{{menu.menu.backToDungeonTracker}}' : '{{menu.menu.backToAllCharacters}}')+'</b></span></a><div style="height:8px"></div>' : '')
    + (window.SHEET && !diceEdit ? '<h3 class="mgroup">{{menu.menu.groupGeneral}}</h3>' : '')
    + (window.SHEET ? (webSync || '') : '<button class="menulink'+(syncOpen?' open':'')+'" data-act="menuview" data-v="sync" aria-expanded="'+syncOpen+'"><span class="mico" aria-hidden="true">🔄</span><span class="dst"><b>{{menu.menu.syncDndBeyond}}</b><span>{{menu.menu.lastSynced}} '+esc(when)+(pend ? ' {{menu.menu.toPush n='+pend+'}}' : '')+(DATA_OLD ? ' {{menu.menu.syncForNewDetails}}' : '')+'</span></span>'+chev(syncOpen)+'</button>'
    + (syncOpen ? syncBody : ''))
    + (window.SHEET && !diceEdit ? '<div style="height:8px"></div><a class="menulink" data-donate href="{{attr:common.support.url}}" target="_blank" rel="noopener"><span class="mico" aria-hidden="true">❤️</span><span class="dst"><b>{{menu.menu.supportDungeonTracker}}</b><span>{{menu.menu.buyACoffeeOn}}</span></span></a>' : '')
    + (window.SHEET && window.openInstall && !diceEdit && !(window.isInstalled && window.isInstalled()) ? '<div style="height:8px"></div><button class="menulink" data-act="install"><span class="mico" aria-hidden="true">📲</span><span class="dst"><b>{{common.install.menu}}</b><span>{{common.install.menuSub}}</span></span></button>' : '')
    + (window.SHEET && !diceEdit ? '<h3 class="mgroup">{{menu.menu.groupCustomise}}</h3>' : '')
    + (window.SHEET && !diceEdit ? portraitRow(menuView === 'portrait', chev) : '')   // your own picture for this character (§18c), first under Customise
    + skinRow(skinOpen, chev)
    + (diceEdit ? '' : tabBarRow(menuView === 'tabs', chev))   // tabs at the top or the bottom of the screen (§15), phones and tablets only
    + '<div style="height:8px"></div>'
    + '<button class="menulink'+(diceOpen?' open':'')+'" data-act="menuview" data-v="dice" aria-expanded="'+diceOpen+'"><span class="mico" aria-hidden="true">🔷</span><span class="dst"><b>{{menu.menu.diceSets}}</b><span>'+esc(DICE_SETS[cur].name)+'</span></span>'+chev(diceOpen)+'</button>'
    + (diceOpen ? diceBody : '')
    + (diceEdit ? '' : rollStyleRow(menuView === 'rolling', chev))   // (each row below brings its own 8px gap above it)
    + (diceEdit ? '' : rollSpeedRow(menuView === 'speed', chev))   // slow / normal / quick (§6b, #51)
    + (diceEdit ? '' : sndRow(menuView === 'sounds', chev))   // sounds on rolls, and your own (§6d)
    + (window.SHEET && !diceEdit ? srMenuRow() : '')
    + (!diceEdit ? unitsRow(menuView === 'units', chev) : '')   // metres or feet (§3b), last under Customise; also on the claude.ai sheet
    + (window.SHEET && !diceEdit ? '<h3 class="mgroup">{{menu.menu.groupHelp}}</h3>' : '')
    + (window.SHEET && !diceEdit ? '<a class="menulink" href="/help.html"><span class="mico" aria-hidden="true">📖</span><span class="dst"><b>{{menu.menu.help}}</b><span>{{menu.menu.helpSub}}</span></span></a>' : '')
    + (window.SHEET && !diceEdit ? tipsRow(menuView === 'tips', chev) : '')   // play a part of the first-time tips again (§99)
    + (window.SHEET && window.openFeedback && !diceEdit ? '<div style="height:8px"></div><button class="menulink" data-act="feedback"><span class="mico" aria-hidden="true">🐞</span><span class="dst"><b>{{menu.menu.reportABugOr}}</b><span class="fit1">{{menu.menu.goesStraightToThe}}</span></span></button>' : '')
    // the small print, as in the site footer (#31): Wizards' Fan Content Policy notice word for word, then "not affiliated"
    + (window.SHEET && !diceEdit ? '<p class="small muted mfine">{{common.footer.fcp}} {{common.footer.fan}}</p>' : '');
  // (no Aye at the bottom since 4 Nov, Menno: every row saves the moment it changes; ×, ☰ again or Escape close it)
  // where the "more above" strip sits: just under the sticky header
  const hd = box.querySelector('.cardhead');
  if (hd) box.style.setProperty('--mhead', Math.max(0, hd.offsetHeight - 12) + 'px');
}
// Web app: ☰ → Theme. The looks (src/looks/, listed by web/sw-register.js: window.Skin) and light / dark / follow the device,
// saved for this character on this device (Skin.set). Empty on claude.ai sheets.
function skinRow(open, chev){
  const K = window.Skin; if (!K || !window.SHEET) return '';
  const cur = K.skin(), mode = K.mode(), it = K.list.find(x => x[0] === cur) || K.list[0], ML = {auto:'{{menu.theme.auto}}', light:'{{menu.theme.light}}', dark:'{{menu.theme.dark}}'};
  return '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="skin" aria-expanded="'+open+'"><span class="mico" aria-hidden="true">🎨</span><span class="dst"><b>{{menu.theme.theme}}</b><span>'+esc(it[1])+', '+ML[mode].toLowerCase()+'</span></span>'+chev(open)+'</button>'
    + (open ? '<div class="msub skinpick"><div class="skingrid">'+K.list.map(([k, n, e, dk, ac, lt, sea, hp]) => '<button class="skinopt'+(k===cur?' on':'')+'" data-act="skinpick" data-k="'+k+'" aria-pressed="'+(k===cur)+'">'
          + '<span class="skinsw" style="--sd:'+dk+';--sa:'+ac+';--sl:'+lt+';--ss:'+(sea||ac)+';--sh:'+(hp||ac)+'"><span class="skini" aria-hidden="true">'+e+'</span><i></i><i></i></span><span class="skinn">'+esc(n)+'</span></button>').join('')+'</div>'
        + '<div class="skinmode" role="group" aria-label="{{attr:menu.theme.lightOrDark}}">'+['auto','light','dark'].map(m => '<button data-act="skinmode" data-m="'+m+'" aria-pressed="'+(m===mode)+'">'+(m==='auto'?'🖥️ ':m==='light'?'☀️ ':'🌙 ')+ML[m]+'</button>').join('')+'</div>'
        + '<p class="small muted" style="margin:6px 2px 0">{{menu.theme.savedForOnThis name='+esc(DATA.name || '{{menu.theme.thisCharacter}}')+'}}</p></div>' : '');
}
// ☰ → Help → Tips: folds open to the three parts of the first-time tips (§99, #82); a part closes the menu and plays
// from its first step, seen or not. Only where tips show at all (not on a shared or copied sheet).
function tipsRow(open, chev){
  if (!tipsOk() || !TIP_PARTS) return '';
  return '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="tips" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">💡</span>'
    + '<span class="dst"><b>{{menu.tips.title}}</b><span>{{menu.tips.sub}}</span></span>'+(chev ? chev(!!open) : '')+'</button>'
    + (open ? '<div class="msub tipparts"><div class="skinmode" role="group" aria-label="{{attr:menu.tips.group}}">'
      + [1, 2, 3].map(n => '<button type="button" data-act="tipsreplay" data-n="'+n+'">'+TIP_PARTS[n][0]+'</button>').join('')+'</div></div>' : '');
}
// ☰ → Customise → Tabs: Top | Bottom, where the tab strip sits on this device (setTabBar, §15). Folds open like the
// other ☰ rows (Menno, 10 Nov: it was the only one showing its buttons all the time); a pick applies at once, like
// light / dark, and the fold stays open. Not on desktop widths, whose tab bar always stays in the header (isDesk, §15).
function tabBarRow(open, chev){
  if (isDesk()) return '';
  const bot = ui.tabBar === 'bottom', b = (p, t, on) => '<button type="button" data-act="tabbar" data-p="'+p+'" aria-pressed="'+on+'">'+t+'</button>';
  return '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="tabs" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">🧭</span>'
    + '<span class="dst"><b id="tabposl">{{menu.tabs.title}}</b><span>'+(bot ? '{{menu.tabs.subBottom}}' : '{{menu.tabs.subTop}}')+'</span></span>'+(chev ? chev(!!open) : '')+'</button>'
    + (open ? '<div class="msub tabpos"><div class="skinmode" role="group" aria-label="{{attr:menu.tabs.group}}">'+b('top', '{{menu.tabs.top}}', !bot)+b('bottom', '{{menu.tabs.bottom}}', bot)+'</div></div>' : '');
}
// picks a look; a different look reloads the page (theme words and dice sets are read at load)
function skinPick(k){ const K = window.Skin; if (!K) return; const was = K.skin(); K.set(k, K.mode());
  const n = (K.list.find(x => x[0] === k) || [k, k])[1];
  if (k !== was) { try { sessionStorage.setItem('dt-saved', '{{plain:menu.theme.savedTheme n='+n+'}}'); } catch (_) {} location.reload(); } else settingSaved('{{plain:menu.theme.savedTheme n='+n+'}}'); }
// ── Setting saved ────────────────────────────────────────────────────────────────────────────────────────
// After any ☰ setting changes (theme, light/dark, dice set, dice rolling): a small sheet with a check that draws
// itself and what changed ("Theme: Icebreaker"), gone after 2 seconds. A look change reloads the page, so its
// message waits in sessionStorage (dt-saved) and shows once the page is back.
function settingSaved(what){
  // a second save while the sheet shows (or leaves) reuses it: new text, the timer starts again, a leaving one turns round
  let el = document.querySelector('.setsaved');
  const note = '<span>{{menu.theme.savedNote what='+esc(what)+'}}</span>';
  if (el) { clearTimeout(el._t); clearTimeout(el._rm); el.classList.remove('out'); const old = el.querySelector(':scope > span'); if (old) old.outerHTML = note; }
  else {
    el = document.createElement('div'); el.className = 'setsaved'; el.setAttribute('role', 'status');
    el.innerHTML = '<svg class="setcheck" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><path d="M7 12.5l3.2 3.2L17 9"/></svg>' + note;
    enterPre(el); document.body.appendChild(el); enterGo(el);
  }
  el._t = setTimeout(() => { el.classList.add('out'); el._rm = setTimeout(() => el.remove(), 200); }, 2000);
}
try { const m = sessionStorage.getItem('dt-saved'); if (m) { sessionStorage.removeItem('dt-saved'); setTimeout(() => settingSaved(m), 400); } } catch (_) {}
// ── First visit: pick a look ─────────────────────────────────────────────────────────────────────────────
// On a player's own sheet in the web app, the first time this device opens a character with no look of its own yet:
// a window with the theme tiles, light / dark / auto, and "Not now". Asked once per character on this device
// (Skin.asked), whatever they pick; the choice is saved for this character only (Skin.set), and can be changed any
// time in ☰ → Theme. Picking a look reloads the page, like the menu does.
function lookAskMaybe(){
  const K = window.Skin, sh = window.SHEET; if (!K || !sh || sh.trial || sh.mine === false || VIEW) return;
  if (navigator.webdriver && !window.LOOK_ASK_TEST) return;   // browser tests: not in the way of their clicks (e2e-look turns it on)
  if (!K.own || !K.who) return; const o = K.own(); if (o.skin || o.asked) return;
  K.asked(); if (!K.own().asked) return;   // storage blocked: never ask (it couldn't remember the answer)
  if (document.querySelector('.modal') || (document.querySelector('#dock') || {}).childElementCount) return;   // something else is open: skip this time
  const prev = document.activeElement, wrap = document.createElement('div');
  wrap.className = 'modal lookask'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', '{{plain:menu.theme.pickATheme}}');
  const paint = () => {
    const cur = K.skin(), mode = K.mode(), ML = {auto:'{{menu.theme.auto}}', light:'{{menu.theme.light}}', dark:'{{menu.theme.dark}}'};
    wrap.innerHTML = '<div class="mbox lookbox"><div class="cardhead"><h3>{{menu.theme.pickATheme2}}</h3><button class="x2" data-i="close" aria-label="{{attr:menu.theme.notNow}}">×</button></div>'
      + '<p class="small muted">{{menu.theme.howSheetLooksOn name='+esc(DATA.name && window.possessive ? window.possessive(DATA.name) : '{{menu.theme.thisCharacterS}}')+'}}</p>'
      + '<div class="skingrid">'+K.list.map(([k, n, e, dk, ac, lt, sea, hp]) => '<button class="skinopt'+(k===cur?' on':'')+'" data-i="look" data-k="'+k+'" aria-pressed="'+(k===cur)+'">'
        + '<span class="skinsw" style="--sd:'+dk+';--sa:'+ac+';--sl:'+lt+';--ss:'+(sea||ac)+';--sh:'+(hp||ac)+'"><span class="skini" aria-hidden="true">'+e+'</span><i></i><i></i></span><span class="skinn">'+esc(n)+'</span></button>').join('')+'</div>'
      + '<div class="skinmode" role="group" aria-label="{{attr:menu.theme.lightOrDark}}">'+['auto','light','dark'].map(m => '<button data-i="mode" data-m="'+m+'" aria-pressed="'+(m===mode)+'">'+(m==='auto'?'🖥️ ':m==='light'?'☀️ ':'🌙 ')+ML[m]+'</button>').join('')+'</div>'
      + '<div class="mbtns"><button class="btn" data-i="close">{{menu.theme.notNow2}}</button></div></div>';
  };
  const close = () => { document.removeEventListener('keydown', key, true); wrap.remove(); if (prev && prev.focus && prev.isConnected) try { prev.focus({preventScroll:true}); } catch(_){} };
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  wrap.addEventListener('click', e => {
    if (e.target === wrap) return close();
    const b = e.target.closest('[data-i]'); if (!b) return;
    if (b.dataset.i === 'close') return close();
    if (b.dataset.i === 'mode') { K.set(K.skin(), b.dataset.m); return paint(); }
    if (b.dataset.i === 'look') { const was = K.skin(); K.set(b.dataset.k, K.mode()); if (b.dataset.k !== was) location.reload(); else close(); }
  });
  document.addEventListener('keydown', key, true);
  paint(); document.body.appendChild(wrap);
  try { wrap.querySelector('.skinopt.on, .skinopt').focus({preventScroll:true}); } catch(_){}
}
if (window.SHEET) setTimeout(lookAskMaybe, 1200);
// light / dark / auto: no reload needed (CSS only)
function skinMode(m){ const K = window.Skin; if (!K) return; K.set(K.skin(), m); paintMenu(); settingSaved({auto:'{{plain:menu.theme.lightDarkFollowsYour}}', light:'{{plain:menu.theme.lightMode}}', dark:'{{plain:menu.theme.darkMode}}'}[m] || m); }
// Desktop windows (rest, menu, Quick roll) leave the way they arrived: fade, lift and shrink a touch; then done().
// Reduced motion: the fade alone, 150 ms.
function winOut(box, done){
  box.getAnimations && box.getAnimations().forEach(x => x.cancel());
  if (!box.animate || keyNow) return done();   // (Escape: gone at once)
  const rm = reduceMotion();
  const an = box.animate(rm ? [{opacity:1}, {opacity:0}] : [{opacity:1, transform:'translate(-50%,0) scale(1)'}, {opacity:0, transform:'translate(-50%,-10px) scale(.97)'}], {duration: rm ? 150 : 180, easing:EASE.out, fill:'forwards'});
  an.onfinish = () => { done(); an.cancel(); };
}
// Opens or closes the ☰ menu. Opening closes the rest window, Quick roll and the HP drawer. Phones: it folds open
// and shut (§4 foldOpen / foldShut); desktop: a window.
function toggleMenu(){
  const mb = $('#menubox');
  if (menuOpen && deskFine() && mb && !mb.hidden && mb.animate) { menuOpen = false; return winOut(mb, () => { mb.hidden = true; paintMenu(); }); }
  if (menuOpen && mb && !mb.hidden && !deskFine()) {
    menuOpen = false; const btn = $('#menubtn'); if (btn) btn.setAttribute('aria-expanded', 'false');
    return foldShut(mb, () => { if (!menuOpen) paintMenu(); });
  }
  menuOpen = !menuOpen;
  if (menuOpen) { if (restMode) closeRest(); if (rollBoxOpen) closeRollBox(); if (drawerKind && !$('#hpedit').hidden) closeDrawer(); }
  const wasShown = !!(mb && !mb.hidden);
  paintMenu(); if (menuOpen && !wasShown) markKey(mb);
  if (menuOpen && mb) foldOpen(mb, !wasShown);
}
// ── Dice sets in the menu ──────────────────────────────────────────────────────────────────────────────────
// diceEdit: the dice list shows ↑ ↓ arrows to reorder instead of picking
let diceEdit = false;
// diceDel: the id of the player's own set whose 🗑 was pressed once (its button now asks "Delete <name>?"), or null
let diceDel = null;
// 🗑 on one of this device's own sets in the list: the first press turns the button into "Delete <name>?"; pressing
// that opens the app's confirm box, and only Delete there removes the set (cdForget, §18b: a character using it goes
// back to the look's default set). Any other press in the menu, or Keep, leaves the set alone.
async function diceDelete(id){
  const own = DICE_CUSTOM.find(e => e.id === id); if (!own) return;
  if (diceDel !== id) { diceDel = id; paintMenu(); const b = document.querySelector('#menubox .dsdel.arm'); if (b) try { b.focus({ preventScroll: true }); } catch (_) {} return; }
  const yes = await confirmBox('{{menu.maker.deleteTitle name='+esc(own.name)+'}}', '{{menu.maker.deleteBody}}', '{{menu.maker.deleteOk}}', true, null, '{{menu.maker.deleteKeep}}');
  diceDel = null;
  if (!yes || !cdForget(id)) paintMenu();
}
// Dice set keys in this device's order (ui.diceOrder), any new sets appended in the theme's order.
function diceKeys(){
  const all = Object.keys(DICE_SETS), saved = (ui.diceOrder || []).filter(k => all.includes(k));
  return saved.concat(all.filter(k => !saved.includes(k)));
}
// Sets grouped by style (DICE_GROUPS: the pirate groups, or the look's own), each group in this device's order.
// Returns [[label, keys, groupKey], …]; sets without a known group come last under "Other" (no groupKey).
function diceGroups(){
  const keys = diceKeys(), labels = DICE_GROUPS, out = [];
  diceGroupKeys().forEach(g => { const ks = keys.filter(k => DICE_SETS[k].group === g); if (ks.length) out.push([labels[g], ks, g]); });
  const rest = keys.filter(k => !labels[DICE_SETS[k].group]); if (rest.length) out.push([out.length ? '{{plain:menu.dice.other}}' : '', rest]);
  return out;
}
// Group order: this device's (ui.diceGroupOrder), new groups appended in the theme's order.
function diceGroupKeys(){
  const all = Object.keys(DICE_GROUPS), saved = (ui.diceGroupOrder || []).filter(g => all.includes(g));
  return saved.concat(all.filter(g => !saved.includes(g)));
}
// moves a dice-set group up (d = -1) or down (d = 1) in the picker
function moveDiceGroup(g, d){
  const gs = diceGroupKeys(), i = gs.indexOf(g), j = i + d; if (i < 0 || j < 0 || j >= gs.length) return;
  [gs[i], gs[j]] = [gs[j], gs[i]]; ui.diceGroupOrder = gs; saveUi(); paintMenu();
}
// move a set up/down within its own group
function moveDiceSet(k, d){
  const keys = diceKeys(), g = DICE_SETS[k].group, same = keys.filter(x => DICE_SETS[x].group === g), a = same.indexOf(k), b = a + d;
  if (a < 0 || b < 0 || b >= same.length) return;
  const i = keys.indexOf(k), j = keys.indexOf(same[b]); [keys[i], keys[j]] = [keys[j], keys[i]]; ui.diceOrder = keys; saveUi(); paintMenu();
}
// Previews a set: a sample throw (a d20 and two random other dice) in it, without selecting it.
let previewNext = null;   // the set tapped while another preview was still rolling: it plays next
function previewDiceSet(k){
  // a short press flash on the card, only on a real tap (never while scrolling the list)
  const row = document.querySelector('.dsprev[data-k="'+k+'"]'); const card = row && row.closest('.dsrow');
  if (card) { card.classList.add('tapped'); setTimeout(() => card.classList.remove('tapped'), 180); }
  if (!DICE_SETS[k]) return;
  // a preview still rolling: this one goes next (tapping through sets felt dead while a throw played)
  if (typeof D3 !== 'undefined' && D3.stopRemote) D3.stopRemote();   // someone else's dice make way (§23)
  if (fxBusy) { if (DICE_PREVIEW) previewNext = k; return; }
  const others = [4,6,8,10,12].sort(() => Math.random() - .5).slice(0, 2).sort((x,y) => y - x);
  DICE_PREVIEW = k;
  fx(null, () => { DICE_PREVIEW = null; const n = previewNext; previewNext = null; if (n && menuOpen) setTimeout(() => previewDiceSet(n), 30); }, [20].concat(others).map(sd => ({s:sd, v:r(sd)})));
  if (!fxBusy) DICE_PREVIEW = null;   // reduced motion: nothing was thrown
}
// After a new player's first 3D throw (with the random set they were given): a small note offering the dice picker,
// once per device. It goes away by itself after 15 s.
function dicePromptMaybe(){
  if (!ui.diceAuto || ui.dicePrompted || VIEW || (window.SHEET && window.SHEET.rec)) return;   // not while recording (try.html?rec=1)
  ui.dicePrompted = true; saveUi();
  const s = DICE_SETS[ui.dice] || {}, el = document.createElement('div'); el.className = 'diceask'; el.setAttribute('role', 'status');
  el.innerHTML = '<span>{{menu.dice.youJustRolledThe}} <b>'+esc(s.name||'')+'</b> {{menu.dice.diceFancyADifferent}}</span>'
    + '<span class="diceaskbtns"><button class="btn small" data-act="diceask">{{menu.dice.chooseDice}}</button><button class="btn small ghost" data-act="diceaskno">{{menu.dice.keepThese}}</button></span>';
  document.body.appendChild(el); setTimeout(() => el.remove(), 15000);
}
// removes that note
function closeDiceAsk(){ const el = document.querySelector('.diceask'); if (el) el.remove(); }
// Selects a set (no throw: the row's preview does that). Remembered on this device, per look: in the web app for this
// character only (Skin.setDice, web/sw-register.js), on claude.ai sheets in ui.diceBySkin.
function pickDiceSet(k){
  if (!DICE_SETS[k]) return; const same = ui.dice === k; ui.dice = k; ui.diceAuto = false;
  if (window.SHEET && window.Skin && window.Skin.setDice) window.Skin.setDice(DICE_LOOK, k); else ui.diceBySkin = Object.assign({}, ui.diceBySkin, { [DICE_LOOK]: k });
  saveUi(); paintMenu();
  if (!same) settingSaved('{{plain:menu.dice.savedDice name='+DICE_SETS[k].name+'}}');
  const b = document.querySelector('.dspick.on'); if (b && b.animate && !reduceMotion()) b.animate([{transform:'scale(.6)'},{transform:'scale(1.15)'},{transform:'scale(1)'}], {duration:260, easing:EASE.out});
}
// ── Rest window: open and close ────────────────────────────────────────────────────────────────────────────
// restMode: null (closed), 'choose', 'short', 'long' or 'done'; restLog: lines about what this rest did
let restMode = null, restLog = [];
// Opens the rest window in a mode (falsy closes it). Phones: it folds open under the top bar; desktop: a window.
function openRest(mode){
  if (!mode) return closeRest();
  if (drawerKind && !$('#hpedit').hidden) closeDrawer();
  if (menuOpen) { menuOpen = false; paintMenu(); }
  if (rollBoxOpen) closeRollBox();
  const box = $('#restbox'); if (!box) return;
  const wasOpen = !box.hidden; clearTimeout(box._swipe);   // (a swipe-away still sliding out is cancelled)
  restMode = mode; if (mode !== 'short') restLog = mode === 'long' ? [] : restLog;
  box.getAnimations && box.getAnimations().forEach(x => x.cancel());
  box.style.transform = box.style.opacity = box.style.transition = '';
  paintRest(); if (!wasOpen) markKey(box);
  if (wasOpen) { if (!keyNow) box.querySelectorAll(':scope > *').forEach(c => c.animate && c.animate([{opacity:0},{opacity:1}], {duration:160, easing:EASE.out})); foldOpen(box, false); return; }
  foldOpen(box, true);   // (desktop: it opens as a window with its own CSS animation, in place)
}
// Closes the rest window. dir 'left' / 'right' slides it out that way (a swipe, then it folds up); otherwise it folds up.
function closeRest(dir){
  const box = $('#restbox'); if (!box || box.hidden) { restMode = null; restLog = []; return paintRest(); }
  const done = () => { restMode = null; restLog = []; box.style.transform = box.style.opacity = box.style.transition = ''; paintRest(); };
  if (deskFine()) return winOut(box, done);   // desktop window: fade and lift out, the reverse of how it came in
  if ((dir === 'left' || dir === 'right') && !reduceMotion()) {
    box.style.transition = 'transform .18s '+EASE.out+', opacity .18s '+EASE.out; box.style.transform = 'translateX('+(dir==='left'?'-':'')+'110%)'; box.style.opacity = '0';
    box._swipe = setTimeout(() => foldShut(box, done), 170);
    return;
  }
  foldShut(box, done);
}
// ── Quick roll drawer ──────────────────────────────────────────────────────────────────────────────────────
let rollBoxOpen = false;
// Opens Quick roll (or closes it when it's open). Closes the menu, the rest window and the HP drawer. Phones: it folds open.
function openRollBox(){
  const box = $('#rollbox'); if (!box) return;
  if (drawerKind && !$('#hpedit').hidden) closeDrawer();
  if (menuOpen) { menuOpen = false; paintMenu(); }
  if (rollBoxOpen && !foldShutting(box)) return closeRollBox();   // (tapped again while it folds shut: it turns round and opens)
  if (restMode) closeRest();
  rollBoxOpen = true;
  box.getAnimations && box.getAnimations().forEach(x => x.cancel());
  box.style.transform = box.style.opacity = box.style.transition = '';
  const wasShown = !box.hidden; clearTimeout(box._swipe);
  paintRollBox(); if (!wasShown) markKey(box);
  foldOpen(box, !wasShown);
}
// Closes Quick roll; dir 'left' / 'right' slides it out that way (a swipe, then it folds up).
function closeRollBox(dir){
  const box = $('#rollbox'); if (!box || box.hidden) { rollBoxOpen = false; return paintRollBox(); }
  const done = () => { rollBoxOpen = false; box.style.transform = box.style.opacity = box.style.transition = ''; paintRollBox(); };
  if (deskFine()) return winOut(box, done);
  if ((dir === 'left' || dir === 'right') && !reduceMotion()) {
    box.style.transition = 'transform .18s '+EASE.out+', opacity .18s '+EASE.out; box.style.transform = 'translateX('+(dir==='left'?'-':'')+'110%)'; box.style.opacity = '0';
    box._swipe = setTimeout(() => foldShut(box, done), 170);
    return;
  }
  foldShut(box, done);
}
// ── Sorting: the Stats tab's skills and Quick roll (Menno, 12 Nov, #79 #80) ───────────────────────────────────
// One control for both, remembered per character (ui is per character): Sheet order (as D&D Beyond lists them), Name,
// Highest first, Lowest first, or Custom order (drag the rows; the order is kept as a list of keys, and rows it
// doesn't know yet go after the known ones, in sheet order).
const SORT_KINDS = ['sheet', 'name', 'high', 'low', 'custom'];
function sortKind(v){ return SORT_KINDS.includes(v) ? v : 'sheet'; }
// the <select>: attrs are its id / class / data attributes
function sortSelect(attrs, cur){
  const t = { sheet:'{{menu.quickRoll.sortSheet}}', name:'{{menu.quickRoll.sortName}}', high:'{{menu.quickRoll.sortHigh}}', low:'{{menu.quickRoll.sortLow}}', custom:'{{menu.quickRoll.sortCustom}}' };
  return '<select '+attrs+' aria-label="{{attr:menu.quickRoll.sortBy}}">'+SORT_KINDS.map(v => '<option value="'+v+'"'+(cur === v ? ' selected' : '')+'>'+t[v]+'</option>').join('')+'</select>';
}
// rows in the chosen order (a copy; Sheet order returns them as they are). keyOf(row) → its key in the custom order,
// labelOf(row) → its name, bonusOf(row) → its bonus. Ties go by name.
function sortRows(rows, by, order, keyOf, labelOf, bonusOf){
  if (by === 'sheet') return rows;
  const name = (x, y) => labelOf(x).localeCompare(labelOf(y));
  if (by === 'name') return rows.slice().sort(name);
  if (by === 'high' || by === 'low') return rows.slice().sort((x, y) => (by === 'high' ? bonusOf(y) - bonusOf(x) : bonusOf(x) - bonusOf(y)) || name(x, y));
  const at = r => { const i = (order || []).indexOf(keyOf(r)); return i < 0 ? 1e6 + rows.indexOf(r) : i; };
  return rows.slice().sort((x, y) => at(x) - at(y));
}
// after a drag inside one list: the dragged keys first in their new order, then every other key as it was (other
// sections keep their places, since each list only compares its own keys)
const dragOrder = (order, prev) => order.concat((prev || []).filter(k => !order.includes(k)));

// The Quick roll rows by section: [[title, rows, kind], …]. Each row is
// {term, label, bonus, sub, q}; q is the lower-case text the search box matches against.
function qrRows(){
  const tag = (s) => s.exp ? 'expertise' : s.prof ? 'proficient' : '';
  const row = (term, label, bonus, sub, q) => ({term, label, bonus, sub, q:(label+' '+sub+' '+(q||'')).toLowerCase()});
  const init = row('Initiative','Initiative',D.initiative,'DEX'+(/Rakish/.test(D.initNote)?' + CHA':'')+(/proficiency/.test(D.initNote)?' + PB':''),'init start fight combat');
  const skills = D.skills.map(s => row(s.name, s.name, s.bonus, abbr(s.a)+(tag(s)?', '+tag(s):''), 'skill'));
  const saves = D.saves.map(s => row(ABIL_NAME[s.a], s.name+' save', s.bonus, abbr(s.a)+(s.prof?', proficient':''), 'save saving throw'));
  const checks = [init].concat(['str','dex','con','int','wis','cha'].map(a => row(ABIL_NAME[a], ABIL_NAME[a]+' check', (D.checkBonus || D.mod)[a], abbr(a)+' raw', 'ability check')));
  // tools: the ones this character is proficient with, plus thieves' tools if they carry them
  const owned = n => (DATA.inventory||[]).some(i => i.name.toLowerCase().startsWith(n.toLowerCase()));
  const toolList = [...new Set(D.profs.tools.map(t => profKey(t)).concat(owned("Thieves' Tools") ? ["Thieves' Tools"] : []))];
  const tools = toolList.map(t => { const ab = toolAbility(t), base = t.split(/\s/)[0].replace(/[’']s?$/,'');
    return row(t, t.replace("'",'’'), toolBonus(ab, base), abbr(ab)+(toolExpert(base)?', expertise':toolProf(base)?', proficient':''), 'tool '+(TOOL_WORDS[t]||'')); });
  // no separate Favourites section any more (Menno, 12 Nov, #80): starred rolls stay in their own section, on top of it
  // and marked in brass, each part in the chosen sort (dragging only in Custom order: paintRollBox, bindQrDrag)
  const by = qrSort(), favs = qrFavs(), sorted = rows => sortRows(rows, by, qrOrder(), r => r.label, r => r.label, r => r.bonus);
  const part = rows => sorted(rows.filter(r => favs.includes(r.label))).concat(sorted(rows.filter(r => !favs.includes(r.label))));
  return [['{{menu.quickRoll.skills}}', part(skills)], ['{{menu.quickRoll.savingThrows}}', part(saves)], ['{{menu.quickRoll.abilityChecks}}', part(checks)], ['{{menu.quickRoll.tools}}', part(tools)]];
}
// Quick roll's sort, remembered per character: sheet (default), name, high, low or custom
const qrSort = () => sortKind(ui.qrSort);
// Quick roll's custom order (labels). Until the player drags, it starts from the favourites' old dragged order.
const qrOrder = () => Array.isArray(ui.qrOrder) ? ui.qrOrder : qrFavs();
// Quick roll favourites (labels). Starts with the old "most used" set until the player changes it.
const qrFavs = () => Array.isArray(ui.qrFav) ? ui.qrFav : ['Initiative','Perception','Stealth','Insight','Investigation','Athletics','Acrobatics'];
// Stars or unstars a Quick roll row and repaints the list in place (search text and scroll positions kept).
function toggleQrFav(l){
  const f = qrFavs().slice(), i = f.indexOf(l); if (i < 0) f.push(l); else f.splice(i, 1); ui.qrFav = f; saveUi();
  qrRepaint();
}
// Redraws Quick roll in place, keeping the search text and both scroll positions
function qrRepaint(){
  const box = $('#rollbox'), q = ($('#qrsearch')||{}).value || '', top = box ? box.scrollTop : 0, lt = box && box.querySelector('.qrlist') ? box.querySelector('.qrlist').scrollTop : 0;
  paintRollBox(); const inp = $('#qrsearch'); if (inp && q) { inp.value = q; inp.dispatchEvent(new Event('input')); }
  if (box) { box.scrollTop = top; const ql = box.querySelector('.qrlist'); if (ql) ql.scrollTop = lt; }
}
// ── Drag to reorder ────────────────────────────────────────────────────────────────────────────────────────
// Drag to reorder a list. Mouse: press and drag. Touch: hold ~0.35 s, then drag (a quick swipe still scrolls).
// root: an element that stays on the page (listeners are bound once per name); name: which list on that root;
// rowSel: the draggable rows inside it; keyOf(row) → its key; done(order) gets the new order of keys.
// A drag never counts as a tap (the click after it is swallowed).
function bindDragList(root, name, rowSel, keyOf, done){
  if (!root || (root._drags = root._drags || {})[name]) return; root._drags[name] = true;
  let d = null;
  // the visible sibling rows of a row
  const rowsNow = row => [...row.parentElement.children].filter(r => r.matches(rowSel) && !r.hidden);
  // the drag starts: measure the rows once, lift the row
  const begin = () => {
    if (!d) return; d.armed = true; d.rows = rowsNow(d.row); d.i = d.rows.indexOf(d.row); d.to = d.i;
    d.tops = d.rows.map(r => r.getBoundingClientRect().top); d.hs = d.rows.map(r => r.getBoundingClientRect().height);
    d.row.classList.add('dragging'); root.classList.add('dragmode'); d.rows.forEach(r => { if (r !== d.row) r.style.transition = 'transform .15s ease'; });
    if (d.touch && navigator.vibrate) try { navigator.vibrate(12); } catch(_){}
  };
  // follow the pointer; rows between the old and new place shift by the dragged row's height (plus the gap)
  const move = y => {
    const dy = y - d.y0; d.row.style.transform = 'translateY('+dy+'px)';
    const mid = d.tops[d.i] + d.hs[d.i]/2 + dy;
    const gap = d.rows.length > 1 ? (d.i + 1 < d.rows.length ? d.tops[d.i+1] - d.tops[d.i] - d.hs[d.i] : d.tops[d.i] - d.tops[d.i-1] - d.hs[d.i-1]) : 0;
    const h = d.hs[d.i] + Math.max(0, gap);
    d.to = d.rows.filter((r, j) => j !== d.i && d.tops[j] + d.hs[j]/2 < mid).length;
    d.rows.forEach((r, j) => { if (j === d.i) return;
      const shift = (d.i < d.to && j > d.i && j <= d.to) ? -h : (d.i > d.to && j >= d.to && j < d.i) ? h : 0;
      r.style.transform = shift ? 'translateY('+shift+'px)' : ''; });
  };
  // drop: reset styles, swallow the next click, report the new order if it changed
  const finish = () => {
    if (!d) return; clearTimeout(d.timer); const was = d; d = null;
    if (!was.armed) return;
    root.classList.remove('dragmode');
    was.rows.forEach(r => { r.style.transform = r.style.transition = ''; }); was.row.classList.remove('dragging');
    const eat = e => { e.stopPropagation(); e.preventDefault(); }; window.addEventListener('click', eat, {capture:true, once:true}); setTimeout(() => window.removeEventListener('click', eat, {capture:true}), 300);
    if (was.to === was.i) return;
    const order = was.rows.map(keyOf), [m] = order.splice(was.i, 1); order.splice(was.to, 0, m);
    done(order);
  };
  root.addEventListener('pointerdown', e => {
    const row = e.target.closest(rowSel); if (!row || !root.contains(row) || e.button > 0) return;
    if (e.target.closest('input,textarea,select,summary')) return;
    if (rowsNow(row).length < 2) return;
    d = {row, y0:e.clientY, x0:e.clientX, pid:e.pointerId, touch: e.pointerType !== 'mouse', armed:false};
    if (d.touch) d.timer = setTimeout(begin, 350);
  });
  root.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.pid) return;
    const dist = Math.hypot(e.clientX - d.x0, e.clientY - d.y0);
    if (!d.armed) { if (d.touch) { if (dist > 8) { clearTimeout(d.timer); d = null; } return; } if (dist < 6) return; begin(); }
    e.preventDefault(); move(e.clientY);
  });
  root.addEventListener('touchmove', e => { if (d && d.armed) e.preventDefault(); }, {passive:false});
  root.addEventListener('contextmenu', e => { if (d && d.touch) e.preventDefault(); });
  // stop the browser starting a text selection on a long press inside a draggable row
  root.addEventListener('selectstart', e => { if (e.target.closest && e.target.closest(rowSel) || (e.target.parentElement && e.target.parentElement.closest(rowSel))) e.preventDefault(); });
  ['pointerup','pointercancel'].forEach(t => root.addEventListener(t, e => { if (d && e.pointerId === d.pid) finish(); }));
}
// Makes Quick roll's rows draggable within their section, only in Custom order (.qrdrag) and not while a search
// filters the list (.qrfinding); repaints with scroll positions kept.
function bindQrDrag(box){
  bindDragList(box, 'qr', '.qrlist:not(.qrfinding) .qrdrag .qrrow', r => r.querySelector('.qrgo').dataset.l, order => {
    ui.qrOrder = dragOrder(order, qrOrder()); saveUi();
    const top = box.scrollTop, ql = box.querySelector('.qrlist'), lt = ql ? ql.scrollTop : 0;
    paintRollBox(); box.scrollTop = top; const q2 = box.querySelector('.qrlist'); if (q2) q2.scrollTop = lt;
  });
}
// Draws Quick roll: pinned title and search, then the sections. The search hides rows that don't match and shows
// each match once.
function paintRollBox(){
  const box = $('#rollbox'), btn = $('#rollbtn'); if (!box) return;
  bindQrDrag(box);
  fitDock();
  box.hidden = !rollBoxOpen; if (btn) btn.setAttribute('aria-expanded', String(rollBoxOpen));
  if (!rollBoxOpen) { box.innerHTML = ''; return; }
  // title and search stay pinned at the top while the list scrolls
  box.innerHTML = '<div class="qrtop"><div class="cardhead" style="margin-bottom:8px"><h2 class="boxh">{{menu.quickRoll.quickRoll}}</h2><button class="x2" data-act="rollboxclose" aria-label="{{attr:menu.quickRoll.close}}">×</button></div>'
    + '<div class="qrfind"><input id="qrsearch" class="qrsearch" type="search" enterkeyhint="search" placeholder="{{attr:menu.quickRoll.searchPerceptionInitiativeSt}}" autocomplete="off">'
    + sortSelect('id="qrsort" class="qrsort"', qrSort()) + '</div></div>'
    + '<div class="qrlist">'+(typeof srToBox === 'function' ? srToBox() : '')+freeBox()+qrRows().map(([title, rows]) => { const drag = qrSort() === 'custom' && rows.length > 1;
      return '<div class="qrsec'+(drag ? ' qrdrag' : '')+'"><h3 class="menuh">'+title+(drag ? '<span class="qrdraghint">'+(deskFine() ? '{{menu.quickRoll.dragToReorder}}' : '{{menu.quickRoll.holdAndDragTo}}')+'</span>' : '')+'</h3>'
        + rows.map(r => { const on = qrFavs().includes(r.label);
          return '<div class="qrrow'+(on ? ' qrstar' : '')+'" data-q="'+esc(r.q)+'"><div class="qrn"><span class="qrl"><button class="spstar'+(on?' on':'')+'" data-act="qrfav" data-l="'+esc(r.label)+'" aria-pressed="'+on+'" aria-label="'+(on?'{{attr:menu.quickRoll.removeFav}}':'{{attr:menu.quickRoll.addFav}}')+'">'+(on?'★':'☆')+'</button><button type="button" class="term" data-term="'+esc(r.term)+'">'+esc(r.label)+'</button></span><span class="small muted">'+esc(r.sub)+'</span></div>'
          + '<button class="btn rollbtn qrgo '+(/ save$/.test(r.label)?'savebtn':'primary')+'" data-act="qroll" data-l="'+esc(r.label)+'" data-b="'+r.bonus+'">'+(/ save$/.test(r.label)?'🛡️ ':'🎲 ')+sgn(r.bonus)+'</button></div>'; }).join('') + '</div>'; }).join('')
    + '<p class="small muted qrnone" hidden>{{menu.quickRoll.nothingMatchesTryA}}</p></div>';
  $('#qrsort').addEventListener('change', e => { ui.qrSort = e.target.value; saveUi(); qrRepaint(); const s = $('#qrsort'); if (s) s.focus(); });
  const inp = $('#qrsearch');
  inp.addEventListener('input', () => {
    const q = inp.value.trim().toLowerCase(); let any = false; box.querySelector('.qrlist').classList.toggle('qrfinding', !!q);
    box.querySelectorAll('.qrsec').forEach(sec => { let n = 0; sec.querySelectorAll('.qrrow').forEach(r => { const on = !q || r.dataset.q.includes(q); r.hidden = !on; if (on) n++; }); sec.hidden = !n; if (n) any = true; });
    // with a search, show each match once (first section wins)
    if (q) { const seen = new Set(); box.querySelectorAll('.qrrow:not([hidden])').forEach(r => { const k = r.querySelector('.qrgo').dataset.l; if (seen.has(k)) r.hidden = true; seen.add(k); }); box.querySelectorAll('.qrsec').forEach(sec => { sec.hidden = !sec.querySelector('.qrrow:not([hidden])'); }); }
    box.querySelector('.qrnone').hidden = any;
  });
}
// ── Free roll ──────────────────────────────────────────────────────────────────────────────────────────────
// Any roll the DM asks for that isn't on the sheet (falling damage, a random table, 3d6 for a homebrew thing): tap
// dice to add them, set a modifier, roll. Same 3D dice and result card as every other roll. The last formula is
// remembered on this device (ui.freeRoll: {d: {sides: count}, m: modifier}). At most 20 of a kind and 40 in all, and a
// modifier within ±50: the same limits the shared table rolls use (server/pb_hooks/table_utils.js).
const FREE_SIDES = [4, 6, 8, 10, 12, 20, 100];
const freeState = () => { const f = ui.freeRoll && typeof ui.freeRoll === 'object' ? ui.freeRoll : {}; return { d: Object.assign({}, f.d || {}), m: +f.m || 0 }; };
const freeCount = f => FREE_SIDES.reduce((t, s) => t + (+f.d[s] || 0), 0);
// "2d6 + 1d8 + 3", or '' when no dice are picked
const freeFormula = f => { const parts = FREE_SIDES.filter(s => f.d[s] > 0).map(s => f.d[s]+'d'+s); return parts.length ? parts.join(' + ') + (f.m ? ' '+(f.m < 0 ? '−' : '+')+' '+Math.abs(f.m) : '') : ''; };
// Free roll starts folded (most rolls are on the sheet). freeOpen keeps the fold's state from the last tap inside it,
// so redrawing #frbox doesn't fold it while you build a roll; a page load folds it again.
let freeOpen = false;
// the section at the top of Quick roll (#frbox): dice buttons with their counts, the formula with − / + for the
// modifier, Clear and Roll (Roll on the right)
function freeBox(){
  const f = freeState(), formula = freeFormula(f);
  return '<details class="qrsec qrfree" id="frbox"'+(freeOpen ? ' open' : '')+'><summary class="menuh frsum">{{menu.free.title}}'+(formula ? ' <span class="frpeek">'+esc(formula)+'</span>' : '')+'<span class="xchev" aria-hidden="true"></span></summary>'
    + '<div class="frdice">'+FREE_SIDES.map(s => '<button type="button" class="btn frdie'+(f.d[s] ? ' on' : '')+'" data-act="frdie" data-s="'+s+'" aria-label="{{attr:menu.free.addDie}} d'+s+'">d'+s+(f.d[s] ? '<span class="frn">×'+f.d[s]+'</span>' : '')+'</button>').join('')+'</div>'
    + '<div class="frline"><span class="frformula'+(formula ? '' : ' muted')+'">'+(formula ? esc(formula) : '{{menu.free.pickDice}}')+'</span>'
      + '<span class="frmod"><button type="button" class="btn small" data-act="frmod" data-d="-1" aria-label="{{attr:menu.free.modDown}}">−</button><b>'+sgn(f.m)+'</b><button type="button" class="btn small" data-act="frmod" data-d="1" aria-label="{{attr:menu.free.modUp}}">+</button></span></div>'
    + '<div class="frrow"><button type="button" class="btn" data-act="frclear"'+(formula || f.m ? '' : ' disabled')+'>{{menu.free.clear}}</button><button type="button" class="btn primary rollbtn" data-act="frgo"'+(formula ? '' : ' disabled')+'>🎲 {{menu.free.roll}}</button></div></details>';
}
// a change to the formula: saved, and only #frbox redrawn (the list keeps its scroll and search)
function freeSet(f){ ui.freeRoll = f; saveUi(); const b = $('#frbox'); if (b) { freeOpen = b.open; b.outerHTML = freeBox(); } }
// one more die of s sides (up to the limits)
function freeDie(s){ const f = freeState(); if ((+f.d[s] || 0) >= 20 || freeCount(f) >= 40) return; f.d[s] = (+f.d[s] || 0) + 1; freeSet(f); }
function freeMod(d){ const f = freeState(); f.m = Math.max(-50, Math.min(50, f.m + d)); freeSet(f); }
function freeClear(){ freeSet({ d: {}, m: 0 }); }
// Rolls it: closes Quick roll, shows the card with "?" while the dice tumble, then the values and the total.
function freeRoll(){
  const f = freeState(), groups = FREE_SIDES.filter(s => f.d[s] > 0).map(s => ({ s, vals: rollDice(+f.d[s], s) }));
  if (!groups.length) return;
  closeRollBox(); closeTip(); cur = null; checkRoll = null;
  let total = groups.reduce((t, g) => t + sum(g.vals), 0) + f.m; const formula = freeFormula(f);
  const card = veil => '<div class="head"><span class="title">'+esc(formula)+'</span><button class="x" data-act="close" aria-label="{{attr:menu.free.close}}">×</button></div>'
    + '<div class="nums"><span class="n'+(veil ? ' still' : '')+'">'+(veil ? '?' : total)+'<small>total</small></span></div>'
    + '<div class="bd">'+groups.map(g => '<div class="ln"><span class="dc">'+g.vals.length+'d'+g.s+'</span> '+(veil ? g.vals.map(() => '<b class="die">?</b>').join(' + ') : g.vals.map(v => dieF(v, 'free')).join(' + '))+(g.vals.length > 1 && !veil ? ' = <b>'+sum(g.vals)+'</b>' : '')+'</div>').join('')
      + (f.m ? '<div class="ln"><span class="lb">{{menu.free.modifier}}</span> <span class="mod">'+sgn(f.m)+'</span></div>' : '') + (veil ? '' : srMark(me.srv)) + '</div>'
    + '<div class="nextrow"><button class="btn done" data-act="close">'+WORD.ok+'</button></div>';
  const me = {}; checkRoll = null; cur = null; freeRoll.me = me;
  showRoll(card(true), false, 'next'); chkEmoji = '🎲';
  afterShared({ dice: groups.map(g => ({n: g.vals.length, s: g.s})), mod: f.m, label: formula, kind: 'quick' },
    (res, srv) => { me.srv = res ? res.srv : srv; if (!res) return; groups.forEach((g, i) => { g.vals = res.vals[i]; }); total = groups.reduce((t, g) => t + sum(g.vals), 0) + f.m; },
    () => fx('chk', () => { if (freeRoll.me !== me || $('#dock').hidden) return; flipKeys.add('free'); showRoll(card(false), true); flipKeys.clear(); },
      groups.flatMap(g => asDice(g.vals, g.s))));
}
// rolls a check from Quick roll (closes the drawer first)
function quickRoll(label, bonus){ closeRollBox(); closeTip(); rollCheck(label, bonus); }
// ── Rests ──────────────────────────────────────────────────────────────────────────────────────────────────
// hit dice left for a class
function hdLeft(h){ return h.total - (S.hd[h.cls]||0); }
// hit-dice pips for the short rest window (tap to spend or undo one rolled with real dice)
function diePips(h, label){
  const left = hdLeft(h);
  return '<div class="pipwrap"><div class="pips">'+pipMask('hd:'+h.cls, h.total, h.total - left).map((u,i)=>{ const ready = !u;
      return '<button class="pip '+(ready?'ready':'used')+'" data-act="hdpip" data-cls="'+esc(h.cls)+'" data-i="'+i+'" data-r="'+(ready?1:0)+'" aria-label="'+esc(h.cls)+' '+h.die+' '+(i+1)+(ready?' {{attr:menu.rest.readyTapWhenRolled}}':' {{attr:menu.rest.rolledTapToUndo}}')+'">'+(ready?'✓':'✕')+'</button>'; }).join('')+'</div>'
    + '<span class="piplbl'+(left?'':' none')+'">'+(label?label+': ':'')+(left?'{{menu.rest.ofLeft left='+left+' total='+h.total+'}}':'{{menu.rest.allUsed}}')+'</span></div>';
}
// hit dice spent during this short rest, per class (for the summary)
let restSpent = {};
// What a short rest gives back, as text: "Action Surge", "all Ki points", "2 Superiority Dice"
const restBackList = () => RES.filter(r => r.short).map(r => r.max === 1 ? r.name : r.short === 'all' ? '{{menu.rest.allOf what='+r.unit[1]+'}}' : r.short+' '+resWord(r, r.short));
// "Restore: Action Surge, 3 Superiority Dice, 1 Second Wind" with the counts that will actually come back; each is a
// tappable term. Says what's already full when nothing needs restoring.
function restNote(bare){
  const t = (term, label) => '<button type="button" class="term" data-term="'+esc(term)+'">'+esc(label)+'</button>';
  const parts = RES.filter(r => r.short && S[r.key] > 0).map(r => { const n = shortBack(r);
    return r.max === 1 ? t(r.name, r.name) : n+' '+t(r.name, resWord(r, n)); });
  if (restRestored) return '{{menu.rest.restored}}';
  const shorts = RES.filter(r => r.short).map(r => esc(r.name));   // names from D&D Beyond: escaped once here, joined into HTML below
  if (!shorts.length) return '{{menu.rest.nothingComesBackOn}}';
  return parts.length ? (bare ? parts.join(', ') : '{{menu.rest.restore list='+parts.join(', ')+'}}') : '{{menu.rest.nothingToRestore}} '+(shorts.length > 1 ? '{{menu.rest.listAnd list='+shorts.slice(0,-1).join(', ')+' last='+shorts.slice(-1)+'}}' : shorts[0])+(shorts.length > 1 ? ' {{menu.rest.areAllFull}}' : ' {{menu.rest.isFull}}');
}
// Short rest: give back the abilities (its own animation and a small result sheet). Done does it silently if you forgot.
let restRestored = false;
// Gives back what a short rest returns for free, once per rest. quiet: no animation or result sheet.
function restoreShort(quiet){
  if (restRestored) return; restRestored = true;
  const back = RES.filter(r => r.short), before = Object.fromEntries(back.map(r => [r.key, S[r.key]]));
  back.forEach(r => { S[r.key] = Math.max(0, S[r.key] - shortBack(r)); }); save(); paintRes();
  if (restBackList().length) restLog.push('{{plain:menu.rest.shortRestBack list='+restBackList().join(', ')+'}}');
  if (quiet) return;
  paintRest();
  const ln = (lb, t) => '<div class="ln"><span class="lb">'+lb+'</span>'+t+'</div>';
  fx('restore', () => showRoll('<div class="head"><span class="title">{{menu.rest.abilitiesRestored}}</span><button class="x" data-act="close" aria-label="{{attr:menu.rest.close}}">×</button></div>'
    + '<div class="bd">'
    + back.map(r => ln((r.emoji ? r.emoji+' ' : '')+esc(r.label||r.name), (r.max-before[r.key])+' → <b>'+(r.max-S[r.key])+'</b> / '+r.max+(r.die?' '+r.die:''))).join('')
    + '</div><div class="nextrow"><button class="btn done" data-act="close">'+WORD.ok+'</button></div>', false, 'next') || autoCloseRoll());
}
// Drawers that don't fit get a "scroll for more" strip until you reach the bottom (and a top one once scrolled).
// Binds its scroll and resize listeners once per box. On phones it also fits the box to the screen first (fitBox).
// The check waits until the box stands still (#51, Menno 11 Nov: the HP, Armour, Speed and Initiative windows showed a
// scroll bar and the strip for a moment although nothing overflowed). While the box or the fold around it is still
// animating open (grid row, fade, a desktop window's arrival), it is .settling: no scroll bar (app.css), no strip.
// Then it is measured, and again whenever it or its content changes size (ResizeObserver) and once the fonts are in.
// (a box that is hidden again is marked closed, so its next opening settles first)
const SCROLL_RO = window.ResizeObserver ? new ResizeObserver(es => es.forEach(e => { const b = e.target.closest('.restbox,.hpmenu'); if (!b) return;
  if (b.hidden) { b._open = false; return; } if (b._upd) b._upd(); })) : null;
function markScroll(box){
  if (!box) return;
  fitBox(box);
  const upd = () => { if (box.hidden) return; fitBox(box);
    if (box.classList.contains('settling')) { box.classList.remove('more', 'moreup'); return; }
    // a few pixels of overflow (rounding, margins) shouldn't make a scroll bar: hide it then
    box.classList.remove('noscroll'); const over = box.scrollHeight - box.clientHeight;
    if (over > 0 && over <= 24) { box.classList.add('noscroll'); box.scrollTop = 0; }
    box.classList.toggle('more', !box.classList.contains('noscroll') && box.scrollHeight - box.scrollTop - box.clientHeight > 10); box.classList.toggle('moreup', box.scrollTop > 10); };
  box._upd = upd;
  if (!box.dataset.scrollhint) { box.dataset.scrollhint = '1'; box.addEventListener('scroll', upd, {passive:true}); window.addEventListener('resize', upd);
    window.addEventListener('scroll', () => { if (!box.hidden) fitBox(box); }, {passive:true});
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => upd()); }
  // watch the box and its content for size changes (re-observing the same element is a no-op)
  if (SCROLL_RO) { SCROLL_RO.observe(box); [...box.children].forEach(c => SCROLL_RO.observe(c)); }
  // settle: wait (at most 1 s) until nothing that can change the box's size or place still moves: an animation or
  // transition on the box or around it (the fold's grid row, a window's arrival). A pulse inside it doesn't count.
  const t0 = performance.now(), moving = () => document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.target
    && a.effect.target.nodeType === 1 && a.effect.target.contains(box));
  const settle = () => { if (moving() && performance.now() - t0 < 1000) { box._settle = setTimeout(settle, 50); return; }
    box.classList.remove('settling'); upd(); };
  const settleLater = () => { clearTimeout(box._settle); requestAnimationFrame(() => requestAnimationFrame(settle)); };
  // only a box that has just opened (or is still moving) settles; a repaint of an open, still box measures at once
  const fresh = !box._open || box.hidden; box._open = !box.hidden;
  if (!fresh && !box.classList.contains('settling')) { requestAnimationFrame(() => { if (moving()) { box.classList.add('settling'); settleLater(); } else upd(); }); return; }
  box.classList.add('settling'); settleLater();
}
// Phones: an open drawer (☰ menu, Quick roll, rests) reaches down to 10 px above the bottom of the screen, whatever
// sits above it in the header, so all three end at the same place and as much as possible fits in the scrolling part
// (Menno, 4 Nov: the menu stopped short of where Quick roll ended, and Quick roll ran past the screen's bottom edge,
// its last row and "scroll for more" strip cut off). Measured from where the box is on screen now, again whenever
// the page scrolls (the header has a banner above it on some sheets until it sticks) or the screen resizes. Desktop
// windows keep their CSS height (app.css).
function fitBox(box){
  if (!box || box.hidden || deskFine()) { if (box) box.style.maxHeight = ''; return; }
  // (without the opening animation's slide: its translateY would leave the box 8 px off once it lands)
  const tf = getComputedStyle(box).transform, m = /^matrix\(([^)]+)\)/.exec(tf), ty = m ? +m[1].split(',')[5] || 0 : 0;
  const top = Math.max(0, box.getBoundingClientRect().top - ty);
  // (with the tabs at the bottom, §15, it ends 10 px above that bar instead of the screen's edge)
  // (written only when it changes: a write makes the next read lay the page out again, and this runs on every scroll
  // while a drawer is open; job #54, 11 Nov)
  const mh = Math.max(260, Math.floor(window.innerHeight - tabBarH() - top - 10)) + 'px';
  if (box.style.maxHeight !== mh) box.style.maxHeight = mh;
}
// ── Scrolling stays in the box ───────────────────────────────────────────────────────────────────────────────
// A swipe or mouse wheel on an open drawer (☰ menu, Quick roll, rests, the HP drawer, ↕ Sections) or a dialog never scrolls the
// page behind it (Menno, 4 Nov: at the end of Quick roll's list the sheet behind moved on). The boxes have
// overscroll-behavior: contain (app.css), which stops the scroll passing on once a box is scrolling; this stops the
// rest: a gesture that starts when nothing under the finger can scroll that way any more (at the end of the list, or
// a box shorter than the screen) is cancelled. Sideways gestures (sliders, wide tables) and pinch zoom are left alone.
const SCROLL_TRAP = '#menubox,#rollbox,#restbox,#hpedit,.jumpmenu,.modal,.fbpop,.ownask';
// true when el or one of its parents up to root can still scroll by dy (down when dy > 0)
function canScrollY(el, dy, root){
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 1
      && (dy > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0)) return true;
    if (n === root) break;
  }
  return false;
}
// The wheel and touchmove listeners must be able to cancel (passive: false), so they sit on the boxes themselves, added
// as each box appears (trapWatch), never on the document: a blocking listener on the document made every finger move
// and wheel turn anywhere on the page wait for the main thread, and the roll card's scrolling stuttered while dice
// rolled (#51, 11 Nov). Each acts only for the innermost box under the pointer (a dialog inside a drawer).
const trapWheel = e => {
  if (e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const root = e.target.closest && e.target.closest(SCROLL_TRAP);
  if (root === e.currentTarget && e.cancelable && !canScrollY(e.target, e.deltaY, root)) e.preventDefault();
};
let trapTouch = null;   // the finger's last place while a touch that started in a box moves: { x, y, root }
document.addEventListener('touchstart', e => {
  const root = e.touches.length === 1 && e.target.closest && e.target.closest(SCROLL_TRAP);
  trapTouch = root ? { x: e.touches[0].clientX, y: e.touches[0].clientY, root } : null;
}, { passive: true });
const trapMove = e => {
  if (!trapTouch || trapTouch.root !== e.currentTarget || e.touches.length !== 1) return;
  const t = e.touches[0], dx = trapTouch.x - t.clientX, dy = trapTouch.y - t.clientY;
  if (Math.abs(dx) > Math.abs(dy) || !dy) return;
  trapTouch.x = t.clientX; trapTouch.y = t.clientY;
  if (e.cancelable && !canScrollY(e.target, dy, trapTouch.root)) e.preventDefault();
};
// put both listeners on every box in node (and node itself); adding the same listener twice is a no-op
const trapBind = node => { if (!node || node.nodeType !== 1) return;
  (node.matches(SCROLL_TRAP) ? [node] : []).concat([...node.querySelectorAll(SCROLL_TRAP)]).forEach(b => {
    b.addEventListener('wheel', trapWheel, { passive: false }); b.addEventListener('touchmove', trapMove, { passive: false }); }); };
// boxes come and go (render() rebuilds the header's drawers, dialogs are added to <body>): bind each new one
trapBind(document.documentElement);
if (window.MutationObserver) new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(trapBind)))
  .observe(document.documentElement, { childList: true, subtree: true });
// The summary sheet at the end of a rest: lines of [label, html]; closes itself after 5 s.
function restSummary(title, lines){
  const ln = (lb, t) => '<div class="ln"><span class="lb">'+lb+'</span>'+t+'</div>';
  showRoll('<span hidden data-heal></span><div class="head"><span class="title">'+title+'</span><button class="x" data-act="close" aria-label="{{attr:menu.rest.close}}">×</button></div>'
    + '<div class="bd">'+lines.map(([a,b]) => ln(a,b)).join('')+'</div><div class="nextrow"><button class="btn done" data-act="close">'+WORD.ok+'</button></div>', false, 'next');
  autoCloseRoll(5000);
}
// Confirmation sheets (rests, restore, healing) close themselves after a few seconds: a thin bar runs out,
// then the sheet slides away. Touching the sheet keeps it open.
const AUTOCLOSE_MS = 4000;   // restore and healing sheets; rest summaries pass 5000
// Closes the roll sheet after ms (default AUTOCLOSE_MS), unless it's touched (then it stays) or hovered (paused).
function autoCloseRoll(ms){
  ms = ms || AUTOCLOSE_MS;
  const card = $('#dock .roll'); if (!card) return; let keep = false;
  card.insertAdjacentHTML('beforeend', '<div class="autobar" aria-hidden="true" style="animation-duration:'+ms+'ms"></div>');
  card.addEventListener('pointerdown', () => { keep = true; card.classList.add('kept'); clearTimeout(t); }, {once: true});
  // mouse hover pauses the countdown (bar freezes), leaving resumes it with the time that was left
  let left = ms, t0 = Date.now(), t = 0;
  const go = () => { t0 = Date.now(); t = setTimeout(() => { if (!keep && card.isConnected && $('#dock .roll') === card) closeRoll(); }, left); };
  card.addEventListener('mouseenter', () => { if (keep) return; clearTimeout(t); left = Math.max(300, left - (Date.now() - t0)); card.classList.add('paused'); });
  card.addEventListener('mouseleave', () => { if (keep || !card.classList.contains('paused')) return; card.classList.remove('paused'); go(); });
  if (card.matches(':hover')) { card.classList.add('paused'); } else go();
}
// Ends the short rest: restores anything not yet restored, closes the window, then the summary.
function finishShortRest(){
  const hp = S.hp, spent = Object.entries(restSpent).filter(([,n]) => n), wasRestored = restRestored;
  restoreShort(true); restSpent = {}; restRestored = false; closeRest();
  // a turn-long state (Reckless Attack, §classes) can't outlast an hour's rest; a long rest clears every on state
  if (S.active && S.active.reckless) { const a = Object.assign({}, S.active); delete a.reckless; S.active = a; save(); paintCombat(); }
  fx('shortrest', () => restSummary('{{menu.rest.shortRestDone}}', [
    ['{{menu.rest.hitPoints}}', '<b>'+hp+'</b> / '+D.hpMax],
    ['{{menu.rest.hitDice}}', spent.length ? '{{menu.rest.diceSpent list='+spent.map(([c,n]) => n+' '+esc(c)).join(', ')+'}}' : '{{menu.rest.noneSpent}}'],
    restBackList().length && ['{{menu.rest.abilities}}', wasRestored ? 'restored' : '{{menu.rest.featuresBack list='+esc(restBackList().join(', '))+'}}']
  ].filter(Boolean)));
}
// Hit dice a long rest gives back, per class: {cls: n}. 2024 rules: all of them. 2014 rules: up to half the
// character's total (at least 1), the biggest dice first (they heal the most). D.ed is the starting class's edition.
function hdLongBack(){
  const out = {}; if (D.ed !== 2014) { D.hitDice.forEach(h => { out[h.cls] = S.hd[h.cls]||0; }); return out; }
  let left = Math.max(1, Math.floor(D.hitDice.reduce((a, h) => a + h.total, 0) / 2));
  D.hitDice.slice().sort((x, y) => +y.die.slice(1) - +x.die.slice(1)).forEach(h => { const n = Math.min(left, S.hd[h.cls]||0); out[h.cls] = n; left -= n; });
  return out;
}
// A magic item's charges back at dawn when the item names dice (r.back '1d6+4', §2 itemCharges): rolls them →
// { dice: [faces], mod, got } (got: the total, never more than was spent). '2' (a fixed number) rolls nothing.
function rollCharges(back){
  const m = /^(\d+)(?:d(\d+)([+-]\d+)?)?$/.exec(back) || [];
  if (!m[2]) return { dice: [], mod: +m[1] || 0, got: +m[1] || 0 };
  const dice = Array.from({ length: +m[1] }, () => r(+m[2])), mod = +(m[3] || 0);
  return { dice, mod, got: Math.max(0, dice.reduce((a, v) => a + v, 0) + mod) };
}
// Long rest: full HP, hit dice (all, or half on 2014 rules) and uses back, temporary HP and concentration end; then the summary.
// A magic item that regains dice of charges at dawn (Staff of Healing 1d6 + 4) rolls them here, D&D Beyond's dawn
// being the long rest; its line on the summary shows the dice (AppTester-04 check, 8 Nov).
function finishLongRest(){
  restGen++;
  const hp = S.hp, back = hdLongBack(), half = D.ed === 2014, nBack = Object.values(back).reduce((a, n) => a + n, 0);
  const rolled = RES.filter(r => r.back).map(r => { const used = Math.max(0, +S[r.key] || 0), x = used ? rollCharges(r.back) : null;
    return { r, x, left: r.max - Math.max(0, used - (x ? x.got : 0)) }; });
  RES.forEach(r => { S[r.key] = 0; }); rolled.forEach(({ r, left }) => { S[r.key] = r.max - left; });
  S.conc = null; S.active = {}; S.hp = D.hpMax; S.temp = 0; if (S.exh) S.exh--;   // a long rest also takes one exhaustion level off (§12b)
  hdRest(back); save(); paintRes();   // (a new reset point in the hit dice ledger, §3: another device's older spends stay gone)
  restLog = [half ? '{{plain:menu.rest.longRestDoneHalf}}' : '{{plain:menu.rest.longRestDoneFull}}']; restSpent = {}; closeRest();
  const dn = b => b.replace(/([+-])/, ' $1 ');   // '1d6+4' → '1d6 + 4'
  rolled.forEach(({ r, x }) => { if (x) restLog.push('{{plain:menu.rest.rolledCharges name='+r.name+' dice='+dn(r.back)+' n='+Math.min(x.got, r.max)+'}}'); });
  const all = RES.filter(r => !r.spell && !r.back);
  fx('longrest', () => restSummary('{{menu.rest.longRestDone}}', [
    ['{{menu.rest.hitPoints}}', hp+' → <b>'+D.hpMax+'</b> / '+D.hpMax],
    ['{{menu.rest.hitDice}}', half ? '{{menu.rest.halfBack n='+nBack+'}}' : '{{menu.rest.allBack dice='+D.hitDice.map(h => h.total+h.die).join(' + ')+'}}'],
    (all.length || RES.some(r => r.spell)) && ['{{menu.rest.abilities}}', '{{menu.rest.featuresBack list='+esc(all.map(r => r.max === 1 ? r.name : '{{menu.rest.allOf what='+r.unit[1]+'}}').concat(RES.some(r => r.spell) ? ['{{menu.rest.allSpellSlots}}'] : []).join(', '))+'}}'],
    // (the item's dice: 1d6 + 4 → [3] + 4 = 7, then what it has now)
    ...rolled.map(({ r, x, left }) => ['🪄 '+esc(r.name), '<span class="lrcharge" data-charge="'+esc(r.key)+'">'+(x ? '<span class="dc">'+dn(r.back)+'</span> '+x.dice.map(v => dieF(v, 'ch')).join(' ')
      + (x.dice.length && x.mod ? ' <span class="mod">'+sgn(x.mod)+'</span>' : '')+' = <b>+'+x.got+'</b>, ' : '{{menu.rest.chargesFull}}, ')+'{{menu.rest.chargesLeft left='+left+' total='+r.max+'}}</span>'])
  ].filter(Boolean)));
}
// Short rest: roll one hit die in the app. Sheet first, then the animation and dice, then the result is written in;
// the die is ticked off and the healing added to HP at that moment (so the HP tile changes with the reveal).
// hdBusy: a hit-die roll is under way (ignore taps until it lands)
let hdBusy = false;
// restGen: bumped by every long rest; a hit-die roll still landing from before it doesn't spend a die or heal after the
// rest restored them (edge-case hunt, 1 Nov 2026: a long rest during the animation lost a die)
let restGen = 0;
// Spends and rolls one hit die of a class during a short rest (heals d + CON, at least 0).
function rollHitDie(cls){
  const h = D.hitDice.find(x=>x.cls===cls); if (!h || hdLeft(h) <= 0 || hdBusy) return;
  hdBusy = true; cur = null; checkRoll = null;
  const sides = +h.die.slice(1), con = D.mod.con, from = S.hp, gen = restGen;
  let v = r(sides), heal = Math.max(0, v + con), srv = null;   // the server's die once it answers (§23)
  const card = veil => '<span hidden data-heal></span><div class="head"><span class="title">{{menu.rest.hitDie cls='+esc(cls)+'}}</span><button class="x" data-act="close" aria-label="{{attr:menu.rest.close}}">×</button></div>'
    + '<div class="nums"><span class="n'+(veil?' still':'')+'">'+(veil?'?':'+'+heal)+'<small>{{menu.rest.hpHealed}}</small></span></div>'
    + '<div class="bd"><div class="ln"><span class="lb">{{menu.rest.hitDie2}}</span><span class="dc">1'+h.die+'</span> '+(veil?'<b class="die q">?</b>':dieF(v,'hd'))+' <span class="mod">'+sgn(con)+'</span> = <b>'+(veil?'?':heal)+'</b></div>'
    + (veil ? '' : '<div class="ln"><span class="lb">Hit points</span>'+from+' → <b>'+S.hp+'</b> / '+D.hpMax+'</div>' + srMark(srv)) + '</div>'
    + (veil ? '' : '<div class="nextrow">'+(hdLeft(h) ? '<button class="btn" data-act="hdroll" data-cls="'+esc(cls)+'">{{menu.rest.rollAnother}}</button>' : '')+'<button class="btn done" data-act="close">'+WORD.ok+'</button></div>');
  showRoll(card(true), false, 'next');
  // the same healing animation as potions and healing spells (the tent one if the die heals nothing)
  afterShared({ dice: [{n:1, s:sides}], mod: con, label: '{{plain:menu.rest.hitDie cls='+cls+'}}', kind: 'hitdie' },
    (res, s2) => { srv = res ? res.srv : s2; if (res) { v = res.vals[0][0]; heal = Math.max(0, v + con); } },
    () => fx(heal > 0 ? 'heal' : 'rest', () => {
    hdBusy = false;
    if (gen !== restGen) return;   // a long rest came in between: it already restored everything
    hdTo(cls, (S.hd[cls]||0) + 1); restSpent[cls] = (restSpent[cls]||0) + 1; S.hp = Math.min(D.hpMax, S.hp + heal);
    restLog.push(cls+' {{plain:menu.rest.rolledHp die='+h.die+' roll='+v+' con='+sgn(con)+' heal='+heal+'}}');
    save(); paintRes(); paintRest();
    flipKeys.add('hd'); if (!$('#dock').hidden) showRoll(card(false), true); flipKeys.clear();   // stays until you tap Aye: easy to miss otherwise
  }, [{s:sides, v}]));
}
// Short rest: spend a hit die rolled with real dice (healing is added by hand on the HP tile).
function spendHitDie(cls){
  const h = D.hitDice.find(x=>x.cls===cls); if (!h || hdLeft(h) <= 0) return;
  hdTo(cls, (S.hd[cls]||0) + 1); restSpent[cls] = (restSpent[cls]||0) + 1; save(); paintRes(); paintRest();   // (hdTo: this device's entry in the ledger, §3)
}
// undo a spent hit die
function unspendHitDie(cls){
  if (!((S.hd[cls]||0) > 0)) return;
  hdTo(cls, (S.hd[cls]||0) - 1); if (restSpent[cls] > 0) restSpent[cls]--; save(); paintRes(); paintRest();
}
// Long rest tooltips: the glossary key for a resource (its own entry, or one made from its description and added
// to G).
function resTerm(r){
  const k = [r.name, ...(r.terms||[]), r.label].find(x => x && G[x]); if (k) return k;
  const txt = String(r.desc||'').replace(/<\/?b>/g, '**').replace(/<[^>]+>/g, '').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"');
  G[r.name] = [r.short ? '{{plain:glossary.restTerms.shortRest}}' : '{{plain:glossary.restTerms.longRest}}', txt || (r.max>1 ? '{{plain:glossary.restTerms.usesMany n='+r.max+'}}' : '{{plain:glossary.restTerms.usesOne n='+r.max+'}}')];
  return r.name;
}
// Glossary entries for the rest screens (hit points, hit dice, spell slots, Pact Magic), added only when G has none.
function lrTerms(){
  const put = (k, v) => { if (!G[k]) G[k] = v; };
  put('Hit points', ['{{plain:glossary.restTerms.health}}', '{{plain:glossary.restTerms.atFullAt0 hpMax='+D.hpMax+'}}']);
  put('Hit dice', ['{{plain:glossary.restTerms.rule}}', '{{plain:glossary.restTerms.healOnAShort con='+sgn(D.mod.con)+' dice='+D.hitDice.map(h => h.total+h.die).join(' + ')+'}}']);
  put('Spell slots', ['{{plain:glossary.restTerms.spellcasting}}', '{{plain:glossary.restTerms.spendOneToCast}}']);
  put('Pact Magic', ['{{plain:glossary.restTerms.spellcasting}}', '{{plain:glossary.restTerms.warlockSlotsAllThe}}']);
}
// Draws the rest window for restMode: choose, short rest (free restores + hit dice), long rest (what comes back), done.
function paintRest(){
  const box = $('#restbox'), btn = $('#restbtn'); if (!box) return;
  fitDock();
  box.hidden = !restMode; if (btn) btn.setAttribute('aria-expanded', String(!!restMode));
  if (!restMode) { box.innerHTML = ''; return; }
  const head = (t) => '<div class="cardhead" style="margin-bottom:6px"><h2 class="boxh">'+t+'</h2><button class="x2" data-act="restclose" aria-label="{{attr:menu.rest.close}}">×</button></div>';
  const log = restLog.length ? '<ul class="restlog">'+restLog.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>' : '';
  if (restMode === 'choose') {
    box.innerHTML = head('{{menu.rest.takeARest}}') + '<div class="restpick">'
      + '<button class="restopt" data-act="restmode" data-rest="short"><b>{{menu.rest.shortRest}}</b><span>{{menu.rest.ourSpendHit}}'+(restBackList().length ? ' {{menu.rest.comeBack list='+esc(restBackList().join(', ').replace(/, ([^,]*)$/, ' and $1')).replace(/^./, ch => ch.toUpperCase())+'}}' : '')+'</span></button>'
      + '<button class="restopt" data-act="restmode" data-rest="long"><b>{{menu.rest.longRest}}</b><span>{{menu.rest.oursEverythingComes}}</span></button></div>'
      + '<div class="mode btnrow" style="justify-content:flex-end;margin-top:10px"><button class="btn" data-act="restclose">{{menu.rest.close2}}</button></div>';
    return;
  }
  if (restMode === 'done') { box.innerHTML = head('{{menu.rest.rested}}') + log + '<div class="mode" style="justify-content:flex-end"><button class="btn done" data-act="restclose">'+WORD.ok+'</button></div>'; return; }
  if (restMode === 'long') {
    // grouped cards: health, abilities, spellcasting, extras
    // every chip opens its tooltip (the feature, the spell, or how slots work)
    // (n: how many come back, ×n; a magic item's dice of charges show as +1d6 + 4)
    const chip = (ic, t, n, term) => '<button type="button" class="lrchip term" data-term="'+esc(term||t)+'">'+(ic ? '<span aria-hidden="true">'+ic+'</span> ' : '')+'<span class="lrt">'+esc(t)+'</span>'+(n ? ' <b>'+(typeof n === 'string' ? esc(n) : '×'+n)+'</b>' : '')+'</button>';
    const tm = (k, t) => '<button type="button" class="term" data-term="'+esc(k)+'">'+esc(t||k)+'</button>';
    lrTerms();
    const abil = RES.filter(r => !r.spell), slots = RES.filter(r => r.spell && !r.freeOf), free = RES.filter(r => r.freeOf);
    const grp = (ic, t, body) => '<div class="lrgrp"><div class="lrh"><span aria-hidden="true">'+ic+'</span> '+t+'</div>'+body+'</div>';
    const notes = MODS.map(m => m.longRestNote).filter(Boolean).concat('{{plain:menu.rest.yourDmMayHand}}');
    box.innerHTML = head('{{menu.rest.longRest8Hours}}')
      + '<p class="small muted" style="margin:0 0 10px">{{menu.rest.everythingComesBack}}</p><div class="lrgrid">'
      + grp('❤️', '{{menu.rest.health}}', '<div class="lrrow"><span>'+tm('Hit points')+'</span><b>'+S.hp+' → '+D.hpMax+'</b></div>'+(S.temp ? '<div class="lrrow small muted"><span>{{menu.rest.temporaryHp}}</span><span>ends</span></div>' : '')
          + '<div class="lrrow"><span>'+tm('Hit dice')+'</span><b>'+(D.ed === 2014 ? '{{menu.rest.halfPreview n='+Object.values(hdLongBack()).reduce((a, n) => a + n, 0)+'}}' : D.hitDice.map(h => h.total+h.die).join(' + '))+'</b></div>')
      + (abil.length ? grp('⚡', '{{menu.rest.abilities2}}', '<div class="lrchips">'+abil.map(r => chip(r.emoji && r.emoji !== '🔋' ? r.emoji : '', r.label || r.name.replace(/^Font of Magic: /,''), r.back ? '+'+r.back.replace(/([+-])/, ' $1 ') : r.max > 1 ? r.max : 0, resTerm(r))).join('')+'</div>') : '')
      + (slots.length || free.length ? grp('🪄', '{{menu.rest.spellcasting}}', '<div class="lrchips">'+slots.map(r => chip('', r.key==='pact' ? 'Pact Magic' : ORD(r.slotLevel), r.max, r.key==='pact' ? 'Pact Magic' : 'Spell slots')).join('')+free.map(r => chip('✨', r.freeOf, r.max > 1 ? r.max : 0, G[r.freeOf] ? r.freeOf : resTerm(r))).join('')+'</div>'
          + (slots.length ? '<div class="small muted" style="margin-top:6px">{{menu.rest.spellSlotsByLevel}}</div>' : '')) : '')
      + grp('📜', '{{menu.rest.also}}', '<ul class="lrnotes">'+notes.map(n => '<li>'+esc(n.replace(/^./, ch => ch.toUpperCase()))+'</li>').join('')+'</ul>')
      + '</div>'
      + '<div class="mode btnrow restnav"><span class="navl"><button class="btn" data-act="restmode" data-rest="choose">{{menu.rest.back3}}</button><button class="btn" data-act="restclose">{{menu.rest.cancel}}</button></span><button class="btn primary" data-act="finishlong">{{menu.rest.takeLongRest}}</button></div>';
    return;
  }
  // short rest: a dice reminder; you throw them yourself and add the total with the HP tile
  const missing = D.hpMax - S.hp, con = D.mod.con;
  const order = D.hitDice.slice().sort((x,y)=> +y.die.slice(1) - +x.die.slice(1));
  box.innerHTML = head('{{menu.rest.shortRest1Hour}}')
    + '<div class="srhp"><span>{{menu.rest.hp}} <b class="num">'+S.hp+'/'+D.hpMax+'</b></span>'+(missing ? '<span class="srmiss">missing <b class="num">'+missing+'</b></span>' : '<span class="srfull">{{menu.rest.alreadyFull}}</span>')+'</div>'
    // first: what comes back for free, with its own Restore button (no dice needed)
    + (RES.some(r => r.short) ? '<div class="srdice srfree"><div class="srhead"><span class="eyebrow">{{menu.rest.comesBackForFree}}</span></div>'
        + '<div class="srfrow"><div class="srfnote">'+restNote(true)+'</div>'
        + '<button class="btn '+(restRestored?'srdone':'primary')+'" data-act="srrestore"'+(restRestored || !RES.some(r => r.short && S[r.key] > 0)?' disabled':'')+'>'+(restRestored?'{{menu.rest.restored3}}':'{{menu.rest.restore3}}')+'</button></div></div>' : '')
    + '<div class="srdice"><div class="srhead"><span class="eyebrow">{{menu.rest.eachDieYouRoll}}</span><button type="button" class="qbtn term" data-term="Rolling hit dice" aria-label="{{attr:menu.rest.howHitDiceWork}}">?</button></div>'
    + order.map((h,i) => { const left = hdLeft(h);
        return '<div class="srrow'+(left?'':' out')+'"><div class="srformula">'+throwHtml('1'+h.die+sgn(con))+'</div>'
          + '<div class="srinfo">{{menu.rest.classDice cls='+esc(h.cls)+'}}</div>'
          + '<div class="srbtns">'+diePips(h)+'</div>'
          + '<div class="srroll"><button class="btn primary rollbtn hdroll" data-act="hdroll" data-cls="'+esc(h.cls)+'"'+(left?'':' disabled')+'>{{menu.rest.roll}}</button></div></div>'; }).join('')
    + '</div>'
    + '<div class="srend restnav"><span class="navl"><button class="btn" data-act="restmode" data-rest="choose">{{menu.rest.back3}}</button><button class="btn" data-act="restclose">{{menu.rest.cancel}}</button></span>'
    + '<span class="navr"><button class="btn primary" data-act="finishshort">{{menu.rest.shortRestDone2}}</button></span></div>';
}



