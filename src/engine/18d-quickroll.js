// ── §18d Quick roll ─────────────────────────────────────────────────────────────────────────────────
// The 🎲 Quick roll drawer on the top bar: any check, save, skill or tool, favourites on top of their section (dragged into
// order with bindDragList, §18c), a search and a sort (sortSelect, sortRows, dragOrder, shared with the Stats tab's skills), plus the free roll (any dice and a modifier). Split from §18 on 12 Nov (#25).
// Uses: ui, saveUi (§3); D, esc, $ (§2); rollCheck (§8); closeTip (§16); showRoll, closeRoll, foldOpen, foldShut, deskFine,
//   reduceMotion (§4); bindDragList (§18c); menuOpen, paintMenu, winOut (§18); closeRest, restMode (§18e).
// State: rollBoxOpen, freeOpen, freeHp.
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
  const done = () => { rollBoxOpen = false; box.style.transform = box.style.opacity = box.style.transition = ''; paintRollBox(); refocus('[data-act="rollflow"]'); };   // (focus back to the Roll tile, #215)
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
// noSheet: the Skills card, whose rows are alphabetical already, so "Default order" would equal Name (#198 item 11)
function sortSelect(attrs, cur, noSheet){
  const t = { sheet:'{{menu.quickRoll.sortSheet}}', name:'{{menu.quickRoll.sortName}}', high:'{{menu.quickRoll.sortHigh}}', low:'{{menu.quickRoll.sortLow}}', custom:'{{menu.quickRoll.sortCustom}}' };
  return '<select '+attrs+' aria-label="{{attr:menu.quickRoll.sortBy}}">'+SORT_KINDS.filter(v => !(noSheet && v === 'sheet')).map(v => '<option value="'+v+'"'+(cur === v ? ' selected' : '')+'>'+t[v]+'</option>').join('')+'</select>';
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
// Quick roll favourites (labels). Until the player stars or unstars anything (ui.qrFav), they're Initiative plus what
// the character is proficient in: skills (expertise too), saving throws and tools (Menno, 25 Nov: "Quick roll should
// automatically favorite the abilities with proficiency"). Worked out each time, so a proficiency a sync adds is
// starred too; once the player changes a star, their own list wins and the defaults never come back on top of it.
const qrFavs = () => Array.isArray(ui.qrFav) ? ui.qrFav : qrDefaultFavs();
function qrDefaultFavs(){
  const toolLabels = [...new Set(D.profs.tools.map(t => profKey(t)))].filter(t => { const base = t.split(/\s/)[0].replace(/[’']s?$/,''); return toolProf(base) || toolExpert(base); })
    .map(t => t.replace("'",'’'));
  return ['Initiative'].concat(D.skills.filter(s => s.prof || s.exp).map(s => s.name), D.saves.filter(s => s.prof).map(s => s.name + ' save'), toolLabels);
}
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
          + (r.label === 'Initiative' ? mineBtn('data-act="qroll" data-l="Initiative" data-b="'+r.bonus+'"', 'Initiative', 'qrmine') : '')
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
// the same without spaces, for the HP drawer's breakdown line: "2d4+2"
const freeShort = f => FREE_SIDES.filter(s => f.d[s] > 0).map(s => f.d[s]+'d'+s).join('+') + (f.m ? (f.m < 0 ? '−' : '+') + Math.abs(f.m) : '');
// Free roll starts folded (most rolls are on the sheet). freeOpen keeps the fold's state from the last tap inside it,
// so redrawing #frbox doesn't fold it while you build a roll; a page load folds it again.
let freeOpen = false;
// freeHp: the same free roll is showing in the HP drawer (§12 hpRollOpen, "🎲 Roll" by the Amount box) rather than in
// Quick roll. There it stays open, says where the roll goes (srToBox) and its total fills the Amount box (hpRollDone)
// instead of being the end of it: Damage, Heal or Temp HP still decide what it does.
let freeHp = false;
// the section at the top of Quick roll (#frbox): dice buttons with their counts, the formula with − / + for the
// modifier, Clear and Roll (Roll on the right)
function freeBox(){
  const f = freeState(), formula = freeFormula(f);
  return '<details class="qrsec qrfree" id="frbox"'+(freeOpen || freeHp ? ' open' : '')+'><summary class="menuh frsum">{{menu.free.title}}'+(formula ? ' <span class="frpeek">'+esc(formula)+'</span>' : '')+'<span class="xchev" aria-hidden="true"></span></summary>'
    + '<div class="frdice">'+FREE_SIDES.map(s => '<button type="button" class="btn frdie'+(f.d[s] ? ' on' : '')+'" data-act="frdie" data-s="'+s+'" aria-label="{{attr:menu.free.addDie}} d'+s+'">d'+s+(f.d[s] ? '<span class="frn">×'+f.d[s]+'</span>' : '')+'</button>').join('')+'</div>'
    + '<div class="frline"><span class="frformula'+(formula ? '' : ' muted')+'">'+(formula ? esc(formula) : '{{menu.free.pickDice}}')+'</span>'
      + '<span class="frmod"><button type="button" class="btn small" data-act="frmod" data-d="-1" aria-label="{{attr:menu.free.modDown}}">−</button><b>'+sgn(f.m)+'</b><button type="button" class="btn small" data-act="frmod" data-d="1" aria-label="{{attr:menu.free.modUp}}">+</button></span></div>'
    + '<div class="frrow"><button type="button" class="btn" data-act="frclear"'+(formula || f.m ? '' : ' disabled')+'>{{menu.free.clear}}</button><button type="button" class="btn primary rollbtn" data-act="frgo"'+(formula ? '' : ' disabled')+'>🎲 {{menu.free.roll}}</button></div></details>';
}
// a change to the formula: saved, and only #frbox redrawn (the list keeps its scroll and search)
function freeSet(f){ ui.freeRoll = f; saveUi(); const b = $('#frbox'); if (b) { if (!freeHp) freeOpen = b.open; b.outerHTML = freeBox(); } }
// one more die of s sides (up to the limits)
function freeDie(s){ const f = freeState(); if ((+f.d[s] || 0) >= 20 || freeCount(f) >= 40) return; f.d[s] = (+f.d[s] || 0) + 1; freeSet(f); }
function freeMod(d){ const f = freeState(); f.m = Math.max(-50, Math.min(50, f.m + d)); freeSet(f); }
function freeClear(){ freeSet({ d: {}, m: 0 }); }
// Rolls it: closes Quick roll, shows the card with "?" while the dice tumble, then the values and the total.
function freeRoll(){
  const f = freeState(), groups = FREE_SIDES.filter(s => f.d[s] > 0).map(s => ({ s, vals: rollDice(+f.d[s], s) }));
  if (!groups.length) return;
  const hp = freeHp && !!$('#hpedit #frbox');   // from the HP drawer: its total goes into the Amount box (§12)
  if (hp) hpRollShut(); else closeRollBox();
  closeTip(); cur = null; checkRoll = null;
  let total = groups.reduce((t, g) => t + sum(g.vals), 0) + f.m; const formula = freeFormula(f);
  const card = veil => '<div class="head"><span class="title">'+esc(formula)+'</span><button class="x" data-act="close" aria-label="{{attr:menu.free.close}}">×</button></div>'
    + '<div class="nums"><span class="n'+(veil ? ' still' : '')+'">'+(veil ? '?' : total)+'<small>total</small></span></div>'
    + '<div class="bd">'+groups.map(g => '<div class="ln"><span class="dc">'+g.vals.length+'d'+g.s+'</span> '+(veil ? g.vals.map(() => '<b class="die">?</b>').join(' + ') : g.vals.map(v => dieF(v, 'free')).join(' + '))+(g.vals.length > 1 && !veil ? ' = <b>'+sum(g.vals)+'</b>' : '')+'</div>').join('')
      + (f.m ? '<div class="ln"><span class="lb">{{menu.free.modifier}}</span> <span class="mod">'+sgn(f.m)+'</span></div>' : '') + (veil ? '' : srMark(me.srv)) + '</div>'
    + '<div class="nextrow"><button class="btn done" data-act="close">'+WORD.ok+'</button></div>';
  const me = {}; checkRoll = null; cur = null; freeRoll.me = me;
  showRoll(card(true), false, 'next'); chkEmoji = '🎲';
  afterShared({ dice: groups.map(g => ({n: g.vals.length, s: g.s})), mod: f.m, label: hp ? '{{plain:sheet.header.hpRoll}}' : formula, kind: 'quick' },
    (res, srv) => { me.srv = res ? res.srv : srv; if (!res) return; groups.forEach((g, i) => { g.vals = res.vals[i]; }); total = groups.reduce((t, g) => t + sum(g.vals), 0) + f.m; },
    () => fx('chk', () => { if (freeRoll.me !== me) return;
      // the HP drawer's Amount box gets the total once the dice land, even if the card was closed early
      if (hp) hpRollDone(freeShort(f) + ' → ' + groups.flatMap(g => g.vals).join('+') + (f.m ? (f.m < 0 ? '−' : '+') + Math.abs(f.m) : '') + ' = ' + Math.max(0, total), Math.max(0, total));
      if ($('#dock').hidden) return; flipKeys.add('free'); showRoll(card(false), true); flipKeys.clear(); },
      groups.flatMap(g => asDice(g.vals, g.s))));
}
// rolls a check from Quick roll (closes the drawer first)
function quickRoll(label, bonus){ closeRollBox(); closeTip(); rollCheck(label, bonus); }
