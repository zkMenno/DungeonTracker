// ── §18 Menu ────────────────────────────────────────────────────────────────────────────────────────
// The ☰ menu on the top bar: General (sync, support, add to home screen), Customise (theme, dice sets, tabs at the top
// or bottom, dice rolling, sounds, others' dice, units), Help (report a bug); the "Setting saved" note; the first
// visit's look picker; the dice sets list (pick, preview, reorder, delete). One file per drawer since 12 Nov (#25):
// the drawers' shared helpers are §18c, Quick roll §18d, rests §18e; "Make your own" dice is §18b.
// Only one drawer is open at a time: each opener closes the others. On desktop (deskFine) they open as windows.
// Uses: S, save, ui, saveUi (§3); D, DATA, WORD, esc (§2); DICE_SETS, DICE_GROUPS, DICE_LOOK, DICE_PREVIEW, DICE_CUSTOM, CD_MAX (§6);
//   openDiceMaker, cdForget (§18b, "Make your own", ✎ and 🗑 in the dice list); confirmBox (§17); closeRollBox, rollBoxOpen (§18d);
//   closeRest, restMode (§18e); foldOpen, foldShut (§4);
//   rollStyleRow (§6b); sndRow (§6d); isDesk, setTabBar (§15, the Tabs row: tabBarRow); unitsRow (§3b); srMenuRow (§23); fx, fxBusy (§5); showRoll, closeRoll, fitDock, deskFine, r (§4); G (§16); window.Skin (web/sw-register.js),
//   window.SHEET; IPIC, itemPicKey (§11, the items' own pictures). Defines reportPics (§20's Report) and helpQ (the "?" links to Help, used by §12, §12b, §18e, §10, §23) and helpWarm.
// State: menuOpen, menuView ('main' | 'sync' | 'dice' | 'skin' | 'tabs' | 'tips' | 'rolling' | 'speed' | 'sounds' | 'units' | 'portrait' | 'report'), diceEdit, diceDel.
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
  const diceOpen = menuView === 'dice', skinOpen = menuView === 'skin';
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
  // one Sync row that opens its own window (§21). Not on a
  // shared sheet (only its owner syncs) nor on a private copy of one (it never syncs: Recopy… on its banner, §13)
  const webSync = !VIEW && !window.SHEET.copy
    ? '<button class="menulink" data-act="syncwin"><span class="mico" aria-hidden="true">🔄</span><span class="dst"><b>{{menu.menu.syncWithDndBeyond}}</b><span>{{menu.menu.lastSynced}} '+esc(when)+(pend ? ' '+(pend===1 ? '{{menu.menu.differenceOne}}' : '{{menu.menu.differenceMany n='+pend+'}}') : '')+(DATA_OLD && !window.SHEET.trial ? ' {{menu.menu.syncForNewDetails}}' : '')+'</span></span><span class="mchev" aria-hidden="true">›</span></button>'
    : null;
  box.innerHTML = '<div class="cardhead" style="margin-bottom:8px"><h2 class="boxh">{{menu.menu.menu}}</h2><button class="x2" data-act="menu" aria-label="{{attr:menu.menu.close}}">×</button></div>'
    // more above: a "scroll for more" strip under the header; more below: the drawers' own strip at the bottom edge
    // (.restbox.more::after; markScroll, app.css)
    + '<div class="mscroll mup" aria-hidden="true"><span></span></div>'
    // in groups (Menno, 30 Oct): back to your characters on top; General: sync,
    // support, add to home screen; Customise: portrait (§18c), theme, dice sets, how dice roll (§6b), rolling with your party (§23), units;
    // Help: the Help page, report a bug. While dice sets are being reordered (diceEdit) only the sets show.
    + (!diceEdit ? '<a class="menulink homelink" href="/"><span class="mico" aria-hidden="true">‹</span><span class="dst"><b>'+(window.SHEET.trial && !window.SHEET.copy ? '{{menu.menu.backToDungeonTracker}}' : '{{menu.menu.backToAllCharacters}}')+'</b></span></a><div style="height:8px"></div>' : '')
    + (!diceEdit ? '<h3 class="mgroup">{{menu.menu.groupGeneral}}</h3>' : '')
    + (webSync || '')
    + (!diceEdit ? '<div style="height:8px"></div><a class="menulink" data-donate href="{{attr:common.support.url}}" target="_blank" rel="noopener"><span class="mico" aria-hidden="true">❤️</span><span class="dst"><b>{{menu.menu.supportDungeonTracker}}</b><span>{{menu.menu.buyACoffeeOn}}</span></span></a>' : '')
    // full screen, while the header has no room for its button (phones: the ⚠ Conditions word comes first, §12 fitHdr)
    + (!diceEdit && fsOk() && (!isDesk() || document.querySelector('.idrow.nofs')) ? '<div style="height:8px"></div><button class="menulink" data-act="fullscreen"><span class="mico" aria-hidden="true">'+(fsEl() ? FS_ICON.off : FS_ICON.on)+'</span><span class="dst"><b>'+(fsEl() ? '{{sheet.page.leaveFullScreen}}' : '{{sheet.page.fullScreen}}')+'</b><span>{{sheet.page.fullScreenSub}}</span></span></button>' : '')
    + (window.openInstall && !diceEdit && !(window.isInstalled && window.isInstalled()) ? '<div style="height:8px"></div><button class="menulink" data-act="install"><span class="mico" aria-hidden="true">📲</span><span class="dst"><b>{{common.install.menu}}</b><span>{{common.install.menuSub}}</span></span></button>' : '')
    + (!diceEdit ? '<h3 class="mgroup">{{menu.menu.groupCustomise}}</h3>' : '')
    + (!diceEdit ? portraitRow(menuView === 'portrait', chev) : '')   // your own picture for this character (§18c), first under Customise
    + skinRow(skinOpen, chev)
    + (diceEdit ? '' : tabBarRow(menuView === 'tabs', chev))   // tabs at the top or the bottom of the screen (§15), phones and tablets only
    + '<div style="height:8px"></div>'
    + '<button class="menulink'+(diceOpen?' open':'')+'" data-act="menuview" data-v="dice" aria-expanded="'+diceOpen+'"><span class="mico" aria-hidden="true">🔷</span><span class="dst"><b>{{menu.menu.diceSets}}</b><span>'+esc(DICE_SETS[cur].name)+'</span></span>'+chev(diceOpen)+'</button>'
    + (diceOpen ? diceBody : '')
    + (diceEdit ? '' : rollStyleRow(menuView === 'rolling', chev))   // (each row below brings its own 8px gap above it)
    + (diceEdit ? '' : rollSpeedRow(menuView === 'speed', chev))
    + (diceEdit ? '' : turnAlertRow(menuView === 'turnalert', chev))   // #346: the buzz and banner on your turn: On / Off
    + (diceEdit ? '' : boardFxRow(menuView === 'boardfx', chev))   // map mode's spell areas: Animated / Still (#257)   // slow / normal / quick (§6b, #51)
    + (diceEdit ? '' : sndRow(menuView === 'sounds', chev))   // sounds on rolls, and your own (§6d)
    + (!diceEdit ? srMenuRow() : '')
    + (!diceEdit ? unitsRow(menuView === 'units', chev) : '')   // metres or feet (§3b), last under Customise
    + (!diceEdit ? '<h3 class="mgroup">{{menu.menu.groupHelp}}</h3>' : '')
    + (!diceEdit ? '<a class="menulink" href="/help" target="_blank" rel="noopener"><span class="mico" aria-hidden="true">📖</span><span class="dst"><b>{{menu.menu.help}}</b><span>{{menu.menu.helpSub}}</span></span></a>' : '')
    + (!diceEdit ? tipsRow(menuView === 'tips', chev) : '')   // play a part of the first-time tips again (§99)
    + (!diceEdit ? reportRow(menuView === 'report', chev) : '')   // 🚩 someone else's uploaded picture (#934), above 🐞
    + (window.openFeedback && !diceEdit ? '<div style="height:8px"></div><button class="menulink" data-act="feedback"><span class="mico" aria-hidden="true">🐞</span><span class="dst"><b>{{menu.menu.reportABugOr}}</b><span class="fit1">{{menu.menu.goesStraightToThe}}</span></span></button>' : '')
    // the small print, as in the site footer (#31): Wizards' Fan Content Policy notice word for word, then "not affiliated"
    + (!diceEdit ? '<p class="small muted mfine">{{common.footer.fcp}}</p><p class="small muted mfine mfan">{{common.footer.fan}}</p>' : '');
  // (no Aye at the bottom since 4 Nov, Menno: every row saves the moment it changes; ×, ☰ again or Escape close it)
  // where the "more above" strip sits: just under the sticky header
  const hd = box.querySelector('.cardhead');
  if (hd) box.style.setProperty('--mhead', Math.max(0, hd.offsetHeight - 12) + 'px');
}
// ☰ → Help → Report a picture (#934, Menno 17 Dec: "reuse 🐞 Feedback"): on a sheet someone else owns (VIEW), the
// pictures uploaded to it that this player sees: its own portrait and its items' own pictures (§11, once the Gear tab
// has loaded them). Not a homebrew item's picture when this account is the table's DM or co-DM (IPIC.dm: theirs to
// change), never for a signed-out visitor (they see no uploads, #548). One picture: the row opens the report at once;
// more: it folds open with one button each. The server works out the file and its owner from the ref (feedback hook).
function reportPics(){
  const S = window.SHEET, id = S && S.character && S.character.id;
  if (!VIEW || !window.openFeedback || !id || S.visitor) return [];
  const out = S.portrait ? [{ ref: 'portrait:' + id, label: '{{plain:menu.report.portrait name=' + DATA.name + '}}' }] : [];
  if (IPIC) for (const i of DATA.inventory) { const k = itemPicKey(i);
    const pic = k && IPIC.by.get(k), ref = pic && 'itempic:' + (pic.table || id) + '/' + k;   // a homebrew item's picture is its table's
    if (pic && (i.custom || !IPIC.dm) && !out.some(x => x.ref === ref)) out.push({ ref, label: i.name }); }
  return out;
}
function reportRow(open, chev){
  const l = reportPics(); if (!l.length) return '';
  const one = l.length === 1, at = x => ' data-ref="'+esc(x.ref)+'" data-label="'+esc(x.label)+'"';
  return '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="'+(one ? 'report"'+at(l[0]) : 'menuview" data-v="report" aria-expanded="'+!!open+'"')+'><span class="mico" aria-hidden="true">🚩</span>'
    + '<span class="dst"><b>{{menu.report.title}}</b><span>'+(one ? esc(l[0].label) : '{{menu.report.sub}}')+'</span></span>'+(one || !chev ? '' : chev(!!open))+'</button>'
    + (open && !one ? '<div class="msub"><div class="skinmode" role="group" aria-label="{{attr:menu.report.title}}">'
      + l.map(x => '<button type="button" data-act="report"'+at(x)+'>'+esc(x.label)+'</button>').join('')+'</div></div>' : '');
}
// Web app: ☰ → Theme. The looks (src/looks/, listed by web/sw-register.js: window.Skin) and light / dark / follow the device,
// saved for this character on this device (Skin.set).
function skinRow(open, chev){
  const K = window.Skin; if (!K) return '';
  const cur = K.skin(), mode = K.mode(), it = K.list.find(x => x[0] === cur) || K.list[0], ML = {auto:'{{menu.theme.auto}}', light:'{{menu.theme.light}}', dark:'{{menu.theme.dark}}'};
  return '<div style="height:8px"></div><button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="skin" aria-expanded="'+open+'"><span class="mico" aria-hidden="true">🎨</span><span class="dst"><b>{{menu.theme.theme}}</b><span>'+esc(it[1])+', '+ML[mode].toLowerCase()+'</span></span>'+chev(open)+'</button>'
    + (open ? '<div class="msub skinpick">'
        // light / dark first, above the looks, so it isn't lost below eight of them (Menno, 2 Dec)
        + '<div class="skinmode" role="group" aria-label="{{attr:menu.theme.lightOrDark}}">'+['auto','light','dark'].map(m => '<button data-act="skinmode" data-m="'+m+'" aria-pressed="'+(m===mode)+'">'+(m==='auto'?'🖥️ ':m==='light'?'☀️ ':'🌙 ')+ML[m]+'</button>').join('')+'</div>'
        + '<div class="skingrid">'+K.list.map(([k, n, e, dk, ac, lt, sea, hp]) => '<button class="skinopt'+(k===cur?' on':'')+'" data-act="skinpick" data-k="'+k+'" aria-pressed="'+(k===cur)+'">'
          + '<span class="skinsw" style="--sd:'+dk+';--sa:'+ac+';--sl:'+lt+';--ss:'+(sea||ac)+';--sh:'+(hp||ac)+'"><span class="skini" aria-hidden="true">'+e+'</span><i></i><i></i></span><span class="skinn">'+esc(n)+'</span></button>').join('')+'</div>'
        + '<p class="small muted" style="margin:6px 2px 0">'+(ACCT ? '{{menu.theme.savedOnAccount}}' : '{{menu.theme.savedForOnThis name='+escName(DATA.name || '{{menu.theme.thisCharacter}}')+'}}')+'</p></div>' : '');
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
  if (k !== was) { try { sessionStorage.setItem('dt-saved', '{{plain:menu.theme.savedTheme n='+n+'}}'); } catch (_) {} menuAfterReload(); location.reload(); } else settingSaved('{{plain:menu.theme.savedTheme n='+n+'}}'); }
// ── Help links (#115) ─────────────────────────────────────────────────────────────────────────────────────────
// Every link to Help opens it in a new tab (its Back closes that tab, so you're back on this sheet). helpQ: the small
// "?" on the busiest panels (HP, Conditions, Rest, Attacks, Share my rolls), opening Help at that topic (#hp,
// #conditions, #rests, #attacks, #table: ids kept stable in src/help.html).
function helpQ(id){
  return '<a class="helpq" href="/help#'+id+'" target="_blank" rel="noopener" aria-label="{{attr:menu.menu.helpHere}}" title="{{attr:menu.menu.helpHere}}">?</a>';
}
// Help works offline at the table: the first time the ☰ menu opens while online (once per visit), the Help page and the
// files it loads are fetched through the service worker, which keeps a copy of every file it knows (web/sw.template.js).
let helpWarmed = false;
function helpWarm(){
  if (helpWarmed || !navigator.serviceWorker || !navigator.serviceWorker.controller || !navigator.onLine) return;
  const c = navigator.connection; if (c && c.saveData) return;
  helpWarmed = true;
  fetch('/help', { credentials: 'same-origin' }).then(r => r.ok ? r.text() : '').then(html => {
    const urls = [...html.matchAll(/(?:src|href)="(\/[^"/][^"]*\.(?:js|css)(?:\?[^"]*)?)"/g)].map(m => m[1]);
    return Promise.all([...new Set(urls)].map(u => fetch(u, { credentials: 'same-origin' }).catch(() => {})));
  }).catch(() => { helpWarmed = false; });
}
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
// A ☰ setting that reloads the page (a theme, a portrait) brings the menu back open at the same section, at once, so
// trying themes doesn't mean opening the menu every time (#198 items 2 and 3, Menno 17 Nov). The open section waits in
// sessionStorage (dt-menu) for one reload.
function menuAfterReload(){ try { sessionStorage.setItem('dt-menu', menuView || 'main'); } catch (_) {} }
try { const v = sessionStorage.getItem('dt-menu'); if (v) { sessionStorage.removeItem('dt-menu');
  setTimeout(() => { if (menuOpen) return; menuView = v; keyOn(); toggleMenu();   // keyOn: opens at once, no fold
    const sec = document.querySelector('#menubox .menulink.open'); if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: 'nearest' }); }, 0); } } catch (_) {}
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
  const wrap = document.createElement('div');
  wrap.className = 'modal lookask'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', '{{plain:menu.theme.pickATheme}}');
  const paint = () => {
    const cur = K.skin(), mode = K.mode(), ML = {auto:'{{menu.theme.auto}}', light:'{{menu.theme.light}}', dark:'{{menu.theme.dark}}'};
    wrap.innerHTML = '<div class="mbox lookbox"><div class="cardhead"><h3>{{menu.theme.pickATheme2}}</h3><button class="x2" data-i="close" aria-label="{{attr:menu.theme.notNow}}">×</button></div>'
      + '<p class="small muted">'+(ACCT ? '{{menu.theme.howSheetsLookAccount}}' : '{{menu.theme.howSheetLooksOn name='+esc(DATA.name && window.possessive ? window.possessive(DATA.name) : '{{menu.theme.thisCharacterS}}')+'}}')+'</p>'
      + '<div class="skingrid">'+K.list.map(([k, n, e, dk, ac, lt, sea, hp]) => '<button class="skinopt'+(k===cur?' on':'')+'" data-i="look" data-k="'+k+'" aria-pressed="'+(k===cur)+'">'
        + '<span class="skinsw" style="--sd:'+dk+';--sa:'+ac+';--sl:'+lt+';--ss:'+(sea||ac)+';--sh:'+(hp||ac)+'"><span class="skini" aria-hidden="true">'+e+'</span><i></i><i></i></span><span class="skinn">'+esc(n)+(k===cur?'<span class="skincur">{{menu.theme.current}}</span>':'')+'</span></button>').join('')+'</div>'
      + '<div class="skinmode" role="group" aria-label="{{attr:menu.theme.lightOrDark}}">'+['auto','light','dark'].map(m => '<button data-i="mode" data-m="'+m+'" aria-pressed="'+(m===mode)+'">'+(m==='auto'?'🖥️ ':m==='light'?'☀️ ':'🌙 ')+ML[m]+'</button>').join('')+'</div>'
      + '<div class="mbtns"><button class="btn" data-i="close">{{menu.theme.notNow2}}</button></div></div>';
  };
  const release = modalKeys(wrap, () => close());   // Escape, Tab stays inside, focus back after
  const close = () => { release(); wrap.remove(); };
  wrap.addEventListener('click', e => {
    if (e.target === wrap) return close();
    const b = e.target.closest('[data-i]'); if (!b) return;
    if (b.dataset.i === 'close') return close();
    if (b.dataset.i === 'mode') { K.set(K.skin(), b.dataset.m); return paint(); }
    if (b.dataset.i === 'look') { const was = K.skin(); K.set(b.dataset.k, K.mode()); if (b.dataset.k !== was) location.reload(); else close(); }
  });
  paint(); document.body.appendChild(wrap);
  // focus on the current theme (H13-22: '.skinopt.on, .skinopt' took the first tile in the grid: a second highlight)
  try { (wrap.querySelector('.skinopt.on') || wrap.querySelector('.skinopt')).focus({preventScroll:true}); } catch(_){}
}
setTimeout(lookAskMaybe, 1200);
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
// Quick roll and the rest window close the same way (#525): a desktop window lifts out (winOut); on a phone, dir 'left'
// or 'right' slides it out that way first (a swipe), then it folds up (foldShut); then done().
function winSwipeOut(box, dir, done){
  if (deskFine()) return winOut(box, done);
  if ((dir === 'left' || dir === 'right') && !reduceMotion()) {
    box.style.transition = 'transform .18s '+EASE.out+', opacity .18s '+EASE.out; box.style.transform = 'translateX('+(dir==='left'?'-':'')+'110%)'; box.style.opacity = '0';
    box._swipe = setTimeout(() => foldShut(box, done), 170);
    return;
  }
  foldShut(box, done);
}
// Opens or closes the ☰ menu. Opening closes the rest window, Quick roll and the HP drawer. Phones: it folds open
// and shut (§4 foldOpen / foldShut); desktop: a window.
function toggleMenu(){
  if (menuOpen && typeof tipsBack === 'function') tipsBack();   // closing: a tip that waited comes back
  if (!menuOpen) helpWarm();   // (Help offline, above)
  const mb = $('#menubox');
  // (closing sends focus that was inside the menu back to ☰: Escape left a keyboard player on the page itself, #215)
  if (menuOpen && deskFine() && mb && !mb.hidden && mb.animate) { menuOpen = false; return winOut(mb, () => { mb.hidden = true; paintMenu(); refocus('#menubtn'); }); }
  if (menuOpen && mb && !mb.hidden && !deskFine()) {
    menuOpen = false; const btn = $('#menubtn'); if (btn) btn.setAttribute('aria-expanded', 'false');
    return foldShut(mb, () => { if (!menuOpen) { paintMenu(); refocus('#menubtn'); } });
  }
  menuOpen = !menuOpen;
  if (menuOpen && typeof tipsAside === 'function') tipsAside(true);   // the tips card never lies over the menu (#1029)
  // opened again while its close is still running (#285; the box is still shown): start at the main list as a finished
  // close would have (paintMenu resets the view only once the fold or fade has ended), and stop the laptop's fade, whose
  // end hides the box. (An open from shut keeps a view set just before it: the theme reload's restore, above.)
  if (menuOpen && mb && !mb.hidden) { menuView = 'main'; diceEdit = false; diceDel = null; if (mb.getAnimations) mb.getAnimations().forEach(x => x.cancel()); }
  if (menuOpen) { if (restMode) closeRest(); if (rollBoxOpen) closeRollBox(); if (drawerKind && !$('#hpedit').hidden) closeDrawer(); if (!deskFine()) hdrCompact(); }   // (phones: the compact header first, #966)
  const wasShown = !!(mb && !mb.hidden);
  paintMenu(); if (menuOpen && !wasShown) markKey(mb);
  if (menuOpen && mb) { foldOpen(mb, !wasShown); if (!wasShown) focusIn(mb, keyNow); }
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
  if (!ui.diceAuto || ui.dicePrompted || VIEW || (window.SHEET.rec)) return;   // not while recording (/try?rec=1)
  ui.dicePrompted = true; saveUi();
  const s = DICE_SETS[ui.dice] || {}, el = document.createElement('div'); el.className = 'diceask'; el.setAttribute('role', 'status');
  el.innerHTML = '<span>{{menu.dice.youJustRolledThe}} <b>'+esc(s.name||'')+'</b> {{menu.dice.diceFancyADifferent}}</span>'
    + '<span class="diceaskbtns"><button class="btn small" data-act="diceask">{{menu.dice.chooseDice}}</button><button class="btn small ghost" data-act="diceaskno">{{menu.dice.keepThese}}</button></span>';
  document.body.appendChild(el); setTimeout(() => el.remove(), 15000);
}
// removes that note
function closeDiceAsk(){ const el = document.querySelector('.diceask'); if (el) el.remove(); }
// Selects a set (no throw: the row's preview does that). Remembered on this device, per look: for this character only
// (Skin.setDice, web/sw-register.js), or in ui.diceBySkin where the looks script is missing.
function pickDiceSet(k){
  if (!DICE_SETS[k]) return; const same = ui.dice === k; ui.dice = k; ui.diceAuto = false;
  if (window.Skin && window.Skin.setDice) window.Skin.setDice(DICE_LOOK, k); else ui.diceBySkin = Object.assign({}, ui.diceBySkin, { [DICE_LOOK]: k });
  saveUi(); paintMenu();
  if (!same) settingSaved('{{plain:menu.dice.savedDice name='+DICE_SETS[k].name+'}}');
  const b = document.querySelector('.dspick.on'); if (b && b.animate && !reduceMotion()) b.animate([{transform:'scale(.6)'},{transform:'scale(1.15)'},{transform:'scale(1)'}], {duration:260, easing:EASE.out});
}

// ☰ → Board effects (map mode phase 2, #257, Menno's P2-4 a): spell areas on the table's board drift and flicker
// gently (Animated, the default) or stay still. Only while this sheet sits at a table. Saved on this device for every
// sheet and the board page (localStorage dt-board-fx, read by web/board-fx.js); reduced motion is always Still.
const boardFx = () => { try { return localStorage.getItem('dt-board-fx') === 'still' ? 'still' : 'anim'; } catch (_) { return 'anim'; } };
function boardFxRow(open, chev){
  if (typeof boardTable !== 'function' || !boardTable()) return '';
  const now = boardFx(), b = (m, t) => '<button data-act="boardfx" data-m="'+m+'" aria-pressed="'+(now === m)+'">'+t+'</button>';
  return '<button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="boardfx" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">✨</span>'
    + '<span class="dst"><b>{{board.fx.setting}}</b><span>'+(now === 'still' ? '{{board.fx.still}}' : '{{board.fx.animated}}')+'</span></span>'+(chev ? chev(!!open) : '')+'</button>'
    + (open ? '<div class="msub"><div class="skinmode" role="group" aria-label="{{attr:board.fx.setting}}">'+b('anim', '{{board.fx.animated}}')+b('still', '{{board.fx.still}}')+'</div>'
      + '<p class="small muted" style="margin:6px 2px 0">{{board.fx.settingNote}} {{rolls.rolling.savedOnThisDevice}}</p></div>' : '');
}
// ☰ → Your turn alerts (#346): the buzz and banner when your turn comes up, and "You're next" one before (§23b
// turnAlert). On by default; Off saved on this device for every sheet and the board page (localStorage dt-turn-alert).
// Only while this sheet sits at a table.
function turnAlertRow(open, chev){
  if (typeof boardTable !== 'function' || !boardTable()) return '';
  const now = turnAlertsOn() ? 'on' : 'off', b = (m, t) => '<button data-act="turnalert" data-m="'+m+'" aria-pressed="'+(now === m)+'">'+t+'</button>';
  return '<button class="menulink'+(open?' open':'')+'" data-act="menuview" data-v="turnalert" aria-expanded="'+!!open+'"><span class="mico" aria-hidden="true">⚔️</span>'
    + '<span class="dst"><b>{{board.extras.alertSetting}}</b><span>'+(now === 'on' ? '{{board.extras.alertOn}}' : '{{board.extras.alertOff}}')+'</span></span>'+(chev ? chev(!!open) : '')+'</button>'
    + (open ? '<div class="msub"><div class="skinmode" role="group" aria-label="{{attr:board.extras.alertSetting}}">'+b('on', '{{board.extras.alertOn}}')+b('off', '{{board.extras.alertOff}}')+'</div>'
      + '<p class="small muted" style="margin:6px 2px 0">{{board.extras.alertNote}} {{rolls.rolling.savedOnThisDevice}}</p></div>' : '');
}
function setTurnAlert(m){
  if (m !== 'on' && m !== 'off') return;
  try { if (m === 'off') localStorage.setItem('dt-turn-alert', 'off'); else localStorage.removeItem('dt-turn-alert'); } catch (_) { /* storage blocked: stays on */ }
  paintMenu();
  if (typeof settingSaved === 'function') settingSaved(m === 'off' ? '{{plain:board.extras.savedOff}}' : '{{plain:board.extras.savedOn}}');
}
function setBoardFx(m){
  if (m !== 'anim' && m !== 'still') return;
  try { localStorage.setItem('dt-board-fx', m); } catch (_) { /* storage blocked: stays Animated */ }
  paintMenu();
  if (typeof settingSaved === 'function') settingSaved(m === 'still' ? '{{plain:board.fx.savedStill}}' : '{{plain:board.fx.savedAnimated}}');
}
